"""从各模型官方 config.json 读出真实结构，算 32K 上下文的 KV 占用。

混合注意力（Qwen3.5 那种 3:1 linear/full）只对 full_attention 层算 KV，
不然后面算内存预算会高估几倍。
"""
import json
import sys
import urllib.request

MODELS = {
    "Qwen3.5-2B": "Qwen/Qwen3.5-2B",
    "Qwen3.5-4B": "Qwen/Qwen3.5-4B",
    "Qwen3.5-9B": "Qwen/Qwen3.5-9B",
    "Gemma4-E2B": "google/gemma-4-E2B-it",
    "Gemma4-E4B": "google/gemma-4-E4B-it",
    "Ministral3-3B": "mistralai/Ministral-3-3B-Instruct-2512",
    "MiniCPM5-2B": "openbmb/MiniCPM5-2B",
}


def get(url, tries=4):
    import time

    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "meta-probe"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(3 + 3 * i)
    raise last


def pick(cfg):
    """取真正承载注意力的配置块。"""
    for key in ("text_config", "language_config", "llm_config", "text"):
        if isinstance(cfg.get(key), dict):
            return cfg[key]
    return cfg


def summarize(name, cfg):
    c = pick(cfg)
    layers = c.get("num_hidden_layers")
    heads = c.get("num_attention_heads")
    kvh = c.get("num_key_value_heads", heads)
    hd = c.get("head_dim")
    hidden = c.get("hidden_size")
    if hd is None and heads and hidden:
        hd = hidden // heads
    ctx = c.get("max_position_embeddings") or cfg.get("max_position_embeddings")
    types = c.get("layer_types") or []
    klen = c.get("attention_key_length") or hd
    head_size = (klen or 0) + (c.get("attention_value_length") or klen or 0)
    if types:
        full = sum(1 for t in types if "full" in str(t) or "sliding" in str(t))
        lin = len(types) - full
    else:
        full = layers
        lin = 0
    if not (full and kvh and head_size):
        return f"{name}\t结构字段不全，跳过"
    kv_tok = full * kvh * head_size * 2
    return (
        f"{name}\tlayers={layers}\tfull_attn={full}\tlinear={lin}"
        f"\theads={heads}\tkv={kvh}\thead_dim={hd}\tctx={ctx}"
        f"\tKV/token={kv_tok/1024:.0f}KB\t32K={kv_tok*32768/1024**3:.2f}GB\t64K={kv_tok*65536/1024**3:.2f}GB"
    )


def main():
    for name, repo in MODELS.items():
        try:
            cfg = get(f"https://hf-mirror.com/{repo}/resolve/main/config.json")
            print(summarize(name, cfg))
        except Exception as e:  # noqa: BLE001
            print(f"{name}\tERR\t{type(e).__name__}: {e}")


if __name__ == "__main__":
    sys.exit(main())
