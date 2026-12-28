package com.codeagent.local;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;

/**
 * 多会话存档：每次「新建」都是一个独立文件，历史互不串味，也能单条删除。
 *
 * 目录结构：
 *   files/sessions/index.json     会话列表（id/标题/更新时间/条数）+ 当前会话 id
 *   files/sessions/<id>.json      单个会话的消息数组，格式和老的 chat.json 完全一致
 *
 * 兼容：首次启动时如果 index 不存在而 chat.json 有内容，就把老存档迁成第一个会话，
 * 老用户的历史不会丢。
 */
public class SessionStore {

    public static class Item {
        public String id;
        public String title;
        public long ts;
        public int count;
    }

    private final Context ctx;
    private final File dir;
    private final File index;

    public SessionStore(Context c) {
        this.ctx = c;
        this.dir = new File(c.getFilesDir(), "sessions");
        if (!dir.exists()) dir.mkdirs();
        this.index = new File(dir, "index.json");
        migrateIfNeeded();
    }

    // ---------------------------------------------------------------- 基础

    private synchronized JSONObject readIndex() {
        try {
            if (index.exists()) {
                String s = Util.readText(index).trim();
                if (s.length() > 0) return new JSONObject(s);
            }
        } catch (Throwable ignored) {
        }
        JSONObject o = new JSONObject();
        try {
            o.put("items", new JSONArray());
            o.put("cur", "");
        } catch (Throwable ignored) {
        }
        return o;
    }

    private synchronized void writeIndex(JSONObject o) {
        try {
            Util.writeText(index, o.toString());
        } catch (Throwable ignored) {
        }
    }

    private static String newId() {
        return "s" + Long.toString(System.currentTimeMillis(), 36);
    }

    /** 标题取第一条用户消息，压成一行，最多 18 个字。 */
    public static String titleOf(JSONArray arr) {
        if (arr == null) return "新对话";
        for (int i = 0; i < arr.length(); i++) {
            JSONObject o = arr.optJSONObject(i);
            if (o == null) continue;
            if (!"user".equals(o.optString("role"))) continue;
            String t = o.optString("text", "").replaceAll("\\s+", " ").trim();
            if (t.startsWith("vid ")) t = "🎬 " + t.substring(4);
            // 附件类提问会把整段文件/转写塞进来，标题只留第一行，自己截断（不带库里的「已截断」后缀）
            if (t.length() > 18) t = t.substring(0, 18) + "…";
            if (t.length() > 0) return t;
        }
        return "新对话";
    }

    // ---------------------------------------------------------------- 迁移

    private void migrateIfNeeded() {
        if (index.exists()) return;
        JSONArray legacy = null;
        File chat = new File(ctx.getFilesDir(), "chat.json");
        try {
            if (chat.exists() && chat.length() > 2) {
                JSONArray a = new JSONArray(Util.readText(chat));
                if (a.length() > 0) legacy = a;
            }
        } catch (Throwable ignored) {
        }
        String id = newId();
        JSONObject idx = readIndex();
        JSONArray items = new JSONArray();
        JSONObject it = new JSONObject();
        try {
            it.put("id", id);
            it.put("title", legacy == null ? "新对话" : titleOf(legacy));
            it.put("ts", System.currentTimeMillis());
            it.put("count", legacy == null ? 0 : legacy.length());
            items.put(it);
            idx.put("items", items);
            idx.put("cur", id);
        } catch (Throwable ignored) {
        }
        writeIndex(idx);
        if (legacy != null) {
            try {
                Util.writeText(fileFor(id), legacy.toString());
                App.append("debug_pipeline.txt", "[会话] 已把旧 chat.json 迁移为多会话：" + id
                        + " · " + legacy.length() + " 条");
            } catch (Throwable ignored) {
            }
        }
    }

    // ---------------------------------------------------------------- 列表

    public synchronized List<Item> items() {
        List<Item> out = new ArrayList<Item>();
        JSONArray a = readIndex().optJSONArray("items");
        if (a != null) {
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o == null) continue;
                Item it = new Item();
                it.id = o.optString("id", "");
                it.title = o.optString("title", "新对话");
                it.ts = o.optLong("ts", 0);
                it.count = o.optInt("count", 0);
                if (it.id.length() > 0) out.add(it);
            }
        }
        Collections.sort(out, new Comparator<Item>() {
            public int compare(Item a1, Item b1) {
                return Long.compare(b1.ts, a1.ts);
            }
        });
        return out;
    }

    public synchronized String currentId() {
        String id = readIndex().optString("cur", "");
        if (id.length() > 0 && fileFor(id).exists()) return id;
        List<Item> list = items();
        return list.isEmpty() ? "" : list.get(0).id;
    }

    public synchronized void setCurrent(String id) {
        JSONObject idx = readIndex();
        try {
            idx.put("cur", id);
        } catch (Throwable ignored) {
        }
        writeIndex(idx);
    }

    public synchronized String create() {
        String id = newId();
        JSONObject idx = readIndex();
        JSONArray items = idx.optJSONArray("items");
        if (items == null) items = new JSONArray();
        JSONObject it = new JSONObject();
        try {
            it.put("id", id);
            it.put("title", "新对话");
            it.put("ts", System.currentTimeMillis());
            it.put("count", 0);
            items.put(it);
            idx.put("items", items);
            idx.put("cur", id);
        } catch (Throwable ignored) {
        }
        writeIndex(idx);
        return id;
    }

    public static class TrashItem {
        public String file;
        public String title;
        public long ts;
        public int count;
    }

    private File trashDir() {
        File td = new File(dir, "trash");
        if (!td.exists()) td.mkdirs();
        return td;
    }

    /** 只允许回收站目录里的简单 json 文件名，挡掉 ../ 和子目录。 */
    public static boolean safeTrashName(String name) {
        return name != null && name.matches("[A-Za-z0-9_-]+\\.json")
                && !name.contains("..") && !name.contains("/") && !name.contains("\\");
    }

    /** 回收站列表，按删除时间倒序。 */
    public synchronized List<TrashItem> trashItems() {
        List<TrashItem> out = new ArrayList<TrashItem>();
        File[] fs = trashDir().listFiles();
        if (fs == null) return out;
        for (File f : fs) {
            if (f == null || !f.isFile() || !safeTrashName(f.getName()) || f.length() <= 2) continue;
            try {
                JSONArray arr = new JSONArray(Util.readText(f));
                TrashItem it = new TrashItem();
                it.file = f.getName();
                it.title = titleOf(arr);
                it.count = arr.length();
                it.ts = f.lastModified();
                out.add(it);
            } catch (Throwable ignored) {
            }
        }
        Collections.sort(out, new Comparator<TrashItem>() {
            public int compare(TrashItem a, TrashItem b) {
                return Long.compare(b.ts, a.ts);
            }
        });
        return out;
    }

    /** 从回收站恢复成一条新会话，返回新会话 id；失败返回 null。 */
    public synchronized String restoreTrash(String fileName) {
        if (!safeTrashName(fileName)) return null;
        try {
            File f = new File(trashDir(), fileName);
            if (!f.exists() || f.length() <= 2) return null;
            JSONArray arr = new JSONArray(Util.readText(f));
            String id = newId();
            // 新会话文件没写成功就不许删回收站原件，否则两边都没了
            if (!Util.writeText(fileFor(id), arr.toString())) {
                App.append("debug_pipeline.txt", "[会话] 恢复失败：写新会话文件不成功 " + fileName);
                return null;
            }
            JSONObject idx = readIndex();
            JSONArray items = idx.optJSONArray("items");
            if (items == null) items = new JSONArray();
            JSONObject it = new JSONObject();
            it.put("id", id);
            it.put("title", titleOf(arr));
            it.put("ts", System.currentTimeMillis());
            it.put("count", arr.length());
            items.put(it);
            idx.put("items", items);
            idx.put("cur", id);
            writeIndex(idx);
            f.delete();
            App.append("debug_pipeline.txt", "[会话] 已从回收站恢复 " + fileName + " → " + id);
            return id;
        } catch (Throwable t) {
            App.append("debug_pipeline.txt", "[会话] 恢复回收站失败 " + fileName + "：" + t);
            return null;
        }
    }

    /** 彻底删除回收站里的某一条，不可恢复。 */
    public synchronized boolean purgeTrash(String fileName) {
        if (!safeTrashName(fileName)) return false;
        File f = new File(trashDir(), fileName);
        boolean ok = f.exists() && f.isFile() && f.delete();
        if (ok) App.append("debug_pipeline.txt", "[会话] 已彻底删除回收站 " + fileName);
        return ok;
    }

    /** 清空回收站，返回真正删掉的文件数。 */
    public synchronized int purgeAllTrash() {
        File[] fs = trashDir().listFiles();
        int n = 0;
        if (fs != null) {
            for (File f : fs) {
                if (f != null && f.isFile() && safeTrashName(f.getName()) && f.delete()) n++;
            }
        }
        App.append("debug_pipeline.txt", "[会话] 已清空回收站 " + n + " 条");
        return n;
    }

    public synchronized void remove(String id) {
        // 删除前先留一份回收站副本：误删（自己点错/坐标点偏）还能从 sessions/trash 捞回来
        // 备份写失败就整条中止：备份不成功还照删，等于把用户这条会话直接烧掉。
        try {
            File src = fileFor(id);
            if (src.exists() && src.length() > 2) {
                File td = new File(dir, "trash");
                if (!td.exists()) td.mkdirs();
                String body = Util.readText(src);
                if (!Util.writeText(new File(td, id + "-" + System.currentTimeMillis() + ".json"), body)) {
                    App.append("debug_pipeline.txt", "[会话] 备份到回收站失败，已中止删除 " + id);
                    return;
                }
                File[] olds = td.listFiles();
                if (olds != null && olds.length > 20) {
                    java.util.Arrays.sort(olds, new java.util.Comparator<File>() {
                        public int compare(File a, File b) {
                            return Long.compare(a.lastModified(), b.lastModified());
                        }
                    });
                    for (int i = 0; i < olds.length - 20; i++) olds[i].delete();
                }
            }
        } catch (Throwable ignored) {
        }
        JSONObject idx = readIndex();
        JSONArray items = idx.optJSONArray("items");
        JSONArray keep = new JSONArray();
        if (items != null) {
            for (int i = 0; i < items.length(); i++) {
                JSONObject o = items.optJSONObject(i);
                if (o == null) continue;
                if (!id.equals(o.optString("id"))) keep.put(o);
            }
        }
        try {
            idx.put("items", keep);
        } catch (Throwable ignored) {
        }
        writeIndex(idx);
        try {
            fileFor(id).delete();
        } catch (Throwable ignored) {
        }
        App.append("debug_pipeline.txt", "[会话] 已删除会话 " + id);
    }

    // ---------------------------------------------------------------- 读写

    /**
     * 会话 id 只可能是「s + 36 进制时间戳」，这里再收一道：任何带斜杠、点号的 id
     * 都不许拼进路径，免得 index.json 被改坏后写到 sessions 目录外面去。
     */
    public File fileFor(String id) {
        String safe = id == null ? "" : id.replaceAll("[^A-Za-z0-9_-]", "");
        return new File(dir, safe + ".json");
    }

    public JSONArray load(String id) {
        try {
            File f = fileFor(id);
            if (f.exists() && f.length() > 2) return new JSONArray(Util.readText(f));
        } catch (Throwable t) {
            App.append("debug_pipeline.txt", "[会话] 读取失败 " + id + "：" + t);
        }
        return new JSONArray();
    }

    /**
     * 存一个会话。必须和 remove()/create() 抢同一把锁：以前这里没加锁，
     * 后台保存和用户删会话同时发生时，index.json 会被后写的那一份整体覆盖，
     * 删掉的会话可能在列表里复活，或者刚改的标题丢掉。
     */
    public synchronized void save(String id, JSONArray arr) {
        if (id == null || id.length() == 0) return;
        try {
            File tmp = new File(dir, id + ".json.tmp");
            Util.writeText(tmp, arr == null ? "[]" : arr.toString());
            File dst = fileFor(id);
            if (!tmp.renameTo(dst)) {
                Util.writeText(dst, arr == null ? "[]" : arr.toString());
                tmp.delete();
            }
        } catch (Throwable ignored) {
        }
        JSONObject idx = readIndex();
        JSONArray items = idx.optJSONArray("items");
        if (items == null) items = new JSONArray();
        for (int i = 0; i < items.length(); i++) {
            JSONObject o = items.optJSONObject(i);
            if (o == null || !id.equals(o.optString("id"))) continue;
            try {
                String oldTitle = o.optString("title", "");
                boolean bad = oldTitle.contains("\n") || oldTitle.contains("已截断")
                        || oldTitle.length() > 24;
                if (arr != null && arr.length() > 0 && (bad || "新对话".equals(oldTitle) || oldTitle.length() == 0)) {
                    o.put("title", titleOf(arr));
                }
                o.put("ts", System.currentTimeMillis());
                o.put("count", arr == null ? 0 : arr.length());
            } catch (Throwable ignored) {
            }
            break;
        }
        try {
            idx.put("items", items);
        } catch (Throwable ignored) {
        }
        writeIndex(idx);
    }
}
