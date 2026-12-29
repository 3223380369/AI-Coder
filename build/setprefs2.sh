#!/system/bin/sh
P=/data/data/com.codeagent.local/shared_prefs/codeagent.xml
sed -i 's|>KEEP<|>Qwen3.5-0.8B-Q4_K_M.gguf<|' $P
sed -i 's|value="18432"|value="8192"|' $P
grep -E 'model_path|n_ctx|http_on|http_port' $P
