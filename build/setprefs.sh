#!/system/bin/sh
P=/data/data/com.codeagent.local/shared_prefs/codeagent.xml
sed -i 's|Qwen3.5-0.8B-Q4_K_M.gguf|KEEP|' $P 2>/dev/null
sed -i 's|Qwen3-4B-Instruct-2507-Q4_K_M.gguf|Qwen3.5-0.8B-Q4_K_M.gguf|' $P
sed -i 's|name="n_ctx" value="18432"|name="n_ctx" value="8192"|' $P
if ! grep -q http_on $P; then
  sed -i 's|</map>|<boolean name="http_on" value="true" /><int name="http_port" value="11434" /></map>|' $P
fi
grep -E 'model_path|n_ctx|http_' $P
