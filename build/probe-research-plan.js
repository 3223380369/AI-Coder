const p=require('D:/codeagent/pc/core/research-profile.js');
const base={chatModel:'D:/codeagent/dl/qwen3.5-9b/Qwen3.5-9B-Q4_K_M.gguf',ctx:16384};
const a=p.resolve(Object.assign({},base,{researchPreset:'auto'}),{});
console.log('自动档：深度 '+a.depth+'，来源 '+a.sources+'，并发 '+a.concurrency+'，缺口轮数 '+a.gapRounds+'，预算 '+a.budget+'，每条摘要 '+a.snippetChars);
const b=p.resolve(Object.assign({},base,{researchPreset:'deep',deepResearchDepth:9,deepResearchSources:42,deepResearchConcurrency:7,deepResearchGapRounds:3,deepResearchGapQueries:5,deepResearchBudget:99999,researchSnippetChars:321}),{});
console.log('手动压深：深度 '+b.depth+'，来源 '+b.sources+'，并发 '+b.concurrency+'，缺口轮数 '+b.gapRounds+'，缺口词数 '+b.gapQueries+'，预算 '+b.budget+'，每条摘要 '+b.snippetChars);
const c=p.resolve(Object.assign({},base,{researchPreset:'fast',deepResearchDepth:0}),{});
console.log('快档：深度 '+c.depth+'，来源 '+c.sources+'，并发 '+c.concurrency);
