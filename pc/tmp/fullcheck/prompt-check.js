// 验证研究汇总提示词的效果：给一段弱证据，看模型是否给出有结论的回答 + 明确缺口行
const http = require('http');

const system = '你是主研究智能体。只能依据给出的编号证据回答；网页证据用 [n] 标注，本地知识库证据用 [Ln] 标注（如 [L1]）；证据不足就明确说不足，不要编造；证据冲突要说明分歧。按研究目标组织答案，不展开明确不做的范围。用简体中文，先结论后要点。\n写作要求：\n1. 先给一句话结论，再分点展开，每条要点句尾必须带编号引用。\n2. 证据弱但方向明确的，写“现有证据显示……（证据强度有限，见 [n]）”，不要整篇只写“无法确定”。\n3. 确实没有证据覆盖的子问题，单独列一行“缺口：<子问题>（缺 <还需要什么证据>）”，让用户知道下一步补什么。\n4. 不要复述证据原文，要按目标做归纳和取舍。';

const user = '研究目标：12G 显存跑本地大模型该选哪个量化等级\n研究范围：量化等级与显存占用\n明确不做：模型架构选择\n\n子问题与提炼目的：\n1. 12G 显存下哪些量化等级能跑（目的：定可用档位；需要：显存占用数据）\n2. 量化对质量的影响（目的：权衡；需要：质量对比数据）\n\n编号证据：\n[1] 某论坛帖：Q4_K_M 四比特量化在 8G 显存上可跑 7B 模型，质量损失通常可接受。\n[2] 某博客：Q8_0 接近原始精度但显存占用约为四比特的两倍。\n\n请给最终答案。';

const body = JSON.stringify({
  messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
  temperature: 0.3,
  max_tokens: 900,
  stream: false,
});

const req = http.request({
  hostname: '127.0.0.1', port: 18080, path: '/v1/chat/completions', method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
}, res => {
  let buf = '';
  res.on('data', d => { buf += d; });
  res.on('end', () => {
    try {
      const j = JSON.parse(buf);
      const text = j.choices[0].message.content || '';
      console.log('回复长度：' + text.length);
      console.log('---- 回复正文 ----');
      console.log(text);
    } catch (e) { console.log('解析失败：' + buf.slice(0, 400)); }
  });
});
req.on('error', e => console.log('请求失败：' + e.message));
req.write(body);
req.end();
