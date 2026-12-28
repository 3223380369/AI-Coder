import io, re

p = r"D:\codeagent\proj\java\com\codeagent\local\BrowserController.java"
s = io.open(p, encoding="utf-8").read()

start = s.find("    /** 维基百科搜索")
if start < 0:
    start = s.find("    private String apiSearchWiki")
end = s.find("    private String runAndExtract")
assert start > 0 and end > start, (start, end)

new = '''    /** GitHub 仓库搜索：直接走官方 API，结构化返回 {标题, 链接, 摘要}。 */
    private List<String[]> githubItems(String query, int maxN) {
        List<String[]> out = new ArrayList<String[]>();
        try {
            HashMap<String, String> hdr = new HashMap<String, String>();
            hdr.put("Accept", "application/vnd.github+json");
            String body = Util.httpGet("https://api.github.com/search/repositories?q="
                    + Util.urlEncode(query) + "&sort=stars&per_page=" + Math.min(maxN, 8),
                    hdr, 15000, 600000);
            JSONObject root = new JSONObject(body);
            JSONArray items = root.optJSONArray("items");
            for (int i = 0; items != null && i < items.length() && out.size() < maxN; i++) {
                JSONObject it = items.getJSONObject(i);
                String name = it.optString("full_name");
                String desc = it.optString("description");
                String extra = "★" + it.optInt("stargazers_count") + " · " + it.optString("language");
                out.add(new String[]{name + "  " + extra, it.optString("html_url"), desc});
            }
        } catch (Throwable ignored) {
        }
        return out;
    }

'''
s = s[:start] + new + s[end:]
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("patched", len(s))