# -*- coding: utf-8 -*-
import io
p = r'D:\codeagent\proj\java\com\codeagent\local\RemoteClient.java'
s = io.open(p, 'r', encoding='utf-8').read()
a = s.count('String body = raw.length() > 0 ? raw.toString() : "{}";')
s = s.replace('String body = raw.length() > 0 ? raw.toString() : "{}";',
              'String rawBody = raw.length() > 0 ? raw.toString() : "{}";')
s = s.replace('JSONObject o = new JSONObject(body);\n                        JSONArray ch = o.optJSONArray("choices");',
              'JSONObject o = new JSONObject(rawBody);\n                        JSONArray ch = o.optJSONArray("choices");')
s = s.replace('+ Util.truncate(body, 200));', '+ Util.truncate(rawBody, 200));')
io.open(p, 'w', encoding='utf-8', newline='').write(s)
print('renamed=%d' % a)
