package com.codeagent.local;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * 只服务一个目的：把「拍照要写入的文件」以 content:// 的形式交给相机应用。
 *
 * 安卓 7 起禁止把 file:// 路径直接传给别的应用（会抛 FileUriExposedException），
 * 正规做法就是自己的 ContentProvider 出 Uri，再用 FLAG_GRANT_WRITE_URI_PERMISSION 临时授权。
 * 这里刻意只暴露缓存目录下的 attach 子目录，别的一律不给，避免变成任意文件读取口子。
 */
public class ShareFileProvider extends ContentProvider {

    public static final String AUTHORITY = "com.codeagent.local.files";

    /** 给缓存目录里的某个文件生成可临时授权的 content 地址。 */
    public static Uri uriFor(File f) {
        return Uri.parse("content://" + AUTHORITY + "/" + Uri.encode(f.getName()));
    }

    /** 只认「缓存目录/attach/文件名」这一种形式，带斜杠、带点点一律拒绝。 */
    private File resolve(Uri uri) {
        String n = uri == null ? null : uri.getLastPathSegment();
        if (n == null || n.length() == 0) return null;
        if (n.contains("/") || n.contains("..") || n.contains("\\")) return null;
        Context c = getContext();
        if (c == null) return null;
        return new File(new File(c.getCacheDir(), "attach"), n);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File f = resolve(uri);
        if (f == null) throw new FileNotFoundException("不接受的路径");
        File dir = f.getParentFile();
        if (dir != null && !dir.exists()) dir.mkdirs();
        int flags;
        if (mode != null && mode.contains("r") && !mode.contains("w")) {
            flags = ParcelFileDescriptor.MODE_READ_ONLY;
        } else {
            flags = ParcelFileDescriptor.MODE_READ_WRITE
                    | ParcelFileDescriptor.MODE_CREATE
                    | ParcelFileDescriptor.MODE_TRUNCATE;
        }
        return ParcelFileDescriptor.open(f, flags);
    }

    @Override
    public String getType(Uri uri) {
        return "image/jpeg";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection,
                        String[] selectionArgs, String sortOrder) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
