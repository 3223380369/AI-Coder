R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(__kernel void flash_attn_kv_pad_f16(
)"
R"(    const global void * k_void, ulong k_offset,
)"
R"(    const global void * v_void, ulong v_offset,
)"
R"(    global void * k_pad_void,
)"
R"(    global void * v_pad_void,
)"
R"(    const int n_kv,
)"
R"(    const int n_head_kv,
)"
R"(    const int n_batch,
)"
R"(    const ulong k_nb1, const ulong k_nb2, const ulong k_nb3,
)"
R"(    const ulong v_nb1, const ulong v_nb2, const ulong v_nb3
)"
R"() {
)"
R"(    const int row_idx = get_global_id(0);
)"
R"(    const int head_kv_idx = get_global_id(1);
)"
R"(    const int batch_idx = get_global_id(2);
)"
R"(
)"
R"(    if (row_idx >= BLOCK_N || head_kv_idx >= n_head_kv || batch_idx >= n_batch) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const int tail_start = n_kv - (n_kv % BLOCK_N);
)"
R"(    const int src_row_idx = tail_start + row_idx;
)"
R"(
)"
R"(    const global char * k_src = (const global char *) k_void + k_offset;
)"
R"(    const global char * v_src = (const global char *) v_void + v_offset;
)"
R"(    global char * k_pad = (global char *) k_pad_void;
)"
R"(    global char * v_pad = (global char *) v_pad_void;
)"
R"(
)"
R"(    const ulong k_dst_offset = ((ulong) batch_idx * (ulong) n_head_kv + (ulong) head_kv_idx) * ((ulong) BLOCK_N * k_nb1) + (ulong) row_idx * k_nb1;
)"
R"(    const ulong v_dst_offset = ((ulong) batch_idx * (ulong) n_head_kv + (ulong) head_kv_idx) * ((ulong) BLOCK_N * v_nb1) + (ulong) row_idx * v_nb1;
)"
R"(
)"
R"(    if (src_row_idx < n_kv) {
)"
R"(        const ulong k_src_offset = (ulong) batch_idx * k_nb3 + (ulong) head_kv_idx * k_nb2 + (ulong) src_row_idx * k_nb1;
)"
R"(        const ulong v_src_offset = (ulong) batch_idx * v_nb3 + (ulong) head_kv_idx * v_nb2 + (ulong) src_row_idx * v_nb1;
)"
R"(
)"
R"(        for (ulong i = 0; i < k_nb1; ++i) {
)"
R"(            k_pad[k_dst_offset + i] = k_src[k_src_offset + i];
)"
R"(        }
)"
R"(        for (ulong i = 0; i < v_nb1; ++i) {
)"
R"(            v_pad[v_dst_offset + i] = v_src[v_src_offset + i];
)"
R"(        }
)"
R"(    } else {
)"
R"(        for (ulong i = 0; i < k_nb1; ++i) {
)"
R"(            k_pad[k_dst_offset + i] = 0;
)"
R"(        }
)"
R"(        for (ulong i = 0; i < v_nb1; ++i) {
)"
R"(            v_pad[v_dst_offset + i] = 0;
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(__kernel void flash_attn_mask_pad_f16(
)"
R"(    const global void * mask_void, ulong mask_offset,
)"
R"(    global void * mask_pad_void,
)"
R"(    const int n_q,
)"
R"(    const int n_kv,
)"
R"(    const ulong mask_nb1,
)"
R"(    const ulong mask_nb2,
)"
R"(    const ulong mask_nb3,
)"
R"(    const int mask_ne2,
)"
R"(    const int mask_ne3
)"
R"() {
)"
R"(    const int col_idx = get_global_id(0);
)"
R"(    const int q_row = get_global_id(1);
)"
R"(    const int mask_slice = get_global_id(2);
)"
R"(
)"
R"(    if (col_idx >= BLOCK_N || q_row >= n_q || mask_slice >= mask_ne2 * mask_ne3) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const int tail_start = n_kv - (n_kv % BLOCK_N);
)"
R"(    const int src_col_idx = tail_start + col_idx;
)"
R"(    const int mask_head_idx = mask_slice % mask_ne2;
)"
R"(    const int mask_batch_idx = mask_slice / mask_ne2;
)"
R"(
)"
R"(    const global char * mask_src_base = (const global char *) mask_void + mask_offset +
)"
R"(        (ulong) mask_batch_idx * mask_nb3 +
)"
R"(        (ulong) mask_head_idx * mask_nb2 +
)"
R"(        (ulong) q_row * mask_nb1;
)"
R"(    const global half * mask_src = (const global half *) mask_src_base;
)"
R"(
)"
R"(    global half * mask_pad = (global half *) mask_pad_void;
)"
R"(    const ulong dst_idx =
)"
R"(        (((ulong) mask_batch_idx * (ulong) mask_ne2 + (ulong) mask_head_idx) * (ulong) n_q + (ulong) q_row) * (ulong) BLOCK_N +
)"
R"(        (ulong) col_idx;
)"
R"(
)"
R"(    mask_pad[dst_idx] = src_col_idx < n_kv ? mask_src[src_col_idx] : (half) (-INFINITY);
)"
R"(}
)"
R"(
)"
R"(// Per-KV-tile mask class. 0=all -inf (skip tile), 1=mixed (apply mask),
)"
R"(// 2=all zero, no -inf (skip mask lookup). Causal diagonal tiles are class 1.
)"
R"(__kernel void flash_attn_blk_f16(
)"
R"(    const global void * mask_void, ulong mask_offset,
)"
R"(    global char * blk,
)"
R"(    const int n_q,
)"
R"(    const int n_kv,
)"
R"(    const ulong mask_nb1,
)"
R"(    const ulong mask_nb2,
)"
R"(    const ulong mask_nb3,
)"
R"(    const int mask_ne2,
)"
R"(    const int mask_ne3
)"
R"() {
)"
R"(    const int kv_block_idx = get_global_id(0);
)"
R"(    const int q_block_idx = get_global_id(1);
)"
R"(    const int mask_slice = get_global_id(2);
)"
R"(
)"
R"(    const int n_q_blocks = (n_q + BLOCK_M - 1) / BLOCK_M;
)"
R"(    const int n_kv_blocks = (n_kv + BLOCK_N - 1) / BLOCK_N;
)"
R"(    if (kv_block_idx >= n_kv_blocks || q_block_idx >= n_q_blocks || mask_slice >= mask_ne2 * mask_ne3) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const int mask_head_idx = mask_slice % mask_ne2;
)"
R"(    const int mask_batch_idx = mask_slice / mask_ne2;
)"
R"(    const int q_start = q_block_idx * BLOCK_M;
)"
R"(    const int k_start = kv_block_idx * BLOCK_N;
)"
R"(    const int q_count = min(BLOCK_M, n_q - q_start);
)"
R"(    const int k_count = min(BLOCK_N, n_kv - k_start);
)"
R"(
)"
R"(    const half neg_max_half = (half) (-65504.0f);
)"
R"(    char has_unmasked = 0;
)"
R"(    char has_masked = 0;
)"
R"(    char has_nonzero = 0;
)"
R"(
)"
R"(    const global char * mask_base = (const global char *) mask_void + mask_offset +
)"
R"(        (ulong) mask_batch_idx * mask_nb3 +
)"
R"(        (ulong) mask_head_idx * mask_nb2;
)"
R"(
)"
R"(    for (int qi = 0; qi < q_count; ++qi) {
)"
R"(        const global half * mask_row = (const global half *) (mask_base + (ulong) (q_start + qi) * mask_nb1) + k_start;
)"
R"(        for (int ki = 0; ki < k_count; ++ki) {
)"
R"(            const half v = mask_row[ki];
)"
R"(            if (v <= neg_max_half) {
)"
R"(                has_masked = 1;
)"
R"(            } else {
)"
R"(                has_unmasked = 1;
)"
R"(                if (v != (half) 0.0f) {
)"
R"(                    has_nonzero = 1;
)"
R"(                }
)"
R"(            }
)"
R"(        }
)"
R"(        if (has_masked && has_unmasked) break;  // mixed tile — short-circuit.
)"
R"(    }
)"
R"(
)"
R"(    char res;
)"
R"(    if (has_unmasked == 0) {
)"
R"(        res = 0;
)"
R"(    } else if (has_masked || has_nonzero) {
)"
R"(        res = 1;
)"
R"(    } else {
)"
R"(        res = 2;
)"
R"(    }
)"
R"(
)"
R"(    blk[((ulong) mask_slice * (ulong) n_q_blocks + (ulong) q_block_idx) * (ulong) n_kv_blocks + (ulong) kv_block_idx] = res;
)"
R"(}
)"
R"(
)"
R"(// V^T for the decomposed flash attention: [dv, n_kv, n_head_kv] (strided) -> [n_kv, dv, n_head_kv]
)"
R"(// (contiguous). This is the layout the Adreno KQV image GEMM reads. A local tile keeps both the
)"
R"(// read and the write coalesced, and the +1 column avoids bank conflicts.
)"
R"(#define FA_VT_TILE 32
)"
R"(#define FA_VT_ROWS 8
)"
R"(__kernel void flash_attn_v_transpose_f16(
)"
R"(    const global void * v_void, ulong v_offset,
)"
R"(    global void * vt_void,
)"
R"(    const int n_kv,
)"
R"(    const int dv,
)"
R"(    const int n_head_kv,
)"
R"(    const ulong v_nb1,
)"
R"(    const ulong v_nb2
)"
R"() {
)"
R"(    __local half tile[FA_VT_TILE][FA_VT_TILE + 1];
)"
R"(
)"
R"(    const int d0 = get_group_id(0) * FA_VT_TILE;
)"
R"(    const int k0 = get_group_id(1) * FA_VT_TILE;
)"
R"(    const int head_kv_idx = get_group_id(2);
)"
R"(
)"
R"(    const int lx = get_local_id(0);
)"
R"(    const int ly = get_local_id(1);
)"
R"(
)"
R"(    const global char * v_head = (const global char *) v_void + v_offset + (ulong) head_kv_idx * v_nb2;
)"
R"(
)"
R"(    for (int r = 0; r < FA_VT_TILE; r += FA_VT_ROWS) {
)"
R"(        const int d  = d0 + lx;
)"
R"(        const int kv = k0 + ly + r;
)"
R"(        half val = (half) 0.0f;
)"
R"(        if (d < dv && kv < n_kv) {
)"
R"(            val = ((const global half *) (v_head + (ulong) kv * v_nb1))[d];
)"
R"(        }
)"
R"(        tile[ly + r][lx] = val;
)"
R"(    }
)"
R"(
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    global half * vt_head = (global half *) vt_void + (ulong) head_kv_idx * (ulong) n_kv * (ulong) dv;
)"
R"(
)"
R"(    for (int r = 0; r < FA_VT_TILE; r += FA_VT_ROWS) {
)"
R"(        const int kv = k0 + lx;
)"
R"(        const int d  = d0 + ly + r;
)"
R"(        if (d < dv && kv < n_kv) {
)"
R"(            vt_head[(ulong) d * (ulong) n_kv + (ulong) kv] = tile[lx][ly + r];
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(// Transpose V and quantize each block of 32 KV rows for the int8 KQV GEMM.
)"
R"(__kernel void flash_attn_v_transpose_q8(
)"
R"(    const global void * v_void, ulong v_offset,
)"
R"(    global void * vt_q_void,            // char, [n_head_kv][dv][kv_pitch]
)"
R"(    global void * vt_d_void,            // half, [n_head_kv][dv][kv_pitch/32]
)"
R"(    const int n_kv,
)"
R"(    const int dv,
)"
R"(    const int n_head_kv,
)"
R"(    const ulong v_nb1,
)"
R"(    const ulong v_nb2,
)"
R"(    const ulong v_nb3,
)"
R"(    const int kv_pitch                  // bytes per V^T row, >= n_kv, multiple of 32
)"
R"() {
)"
R"(    __local half tile[FA_VT_TILE][FA_VT_TILE + 1];
)"
R"(
)"
R"(    const int d0 = get_group_id(0) * FA_VT_TILE;
)"
R"(    const int k0 = get_group_id(1) * FA_VT_TILE;
)"
R"(    const int head_kv_idx = get_group_id(2) % n_head_kv;
)"
R"(    const int batch_idx   = get_group_id(2) / n_head_kv;
)"
R"(
)"
R"(    const int lx = get_local_id(0);
)"
R"(    const int ly = get_local_id(1);
)"
R"(
)"
R"(    const global char * v_head = (const global char *) v_void + v_offset +
)"
R"(        (ulong) batch_idx * v_nb3 + (ulong) head_kv_idx * v_nb2;
)"
R"(
)"
R"(    for (int r = 0; r < FA_VT_TILE; r += FA_VT_ROWS) {
)"
R"(        const int d  = d0 + lx;
)"
R"(        const int kv = k0 + ly + r;
)"
R"(        half val = (half) 0.0f;
)"
R"(        if (d < dv && kv < n_kv) {
)"
R"(            val = ((const global half *) (v_head + (ulong) kv * v_nb1))[d];
)"
R"(        }
)"
R"(        tile[ly + r][lx] = val;
)"
R"(    }
)"
R"(
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    const int lid  = ly * FA_VT_TILE + lx;
)"
R"(    const int nblk = kv_pitch / FA_VT_TILE;
)"
R"(
)"
R"(    if (lid < FA_VT_TILE) {
)"
R"(        const int d = d0 + lid;
)"
R"(        if (d < dv) {
)"
R"(            const ulong hbase = ((ulong) batch_idx * (ulong) n_head_kv + (ulong) head_kv_idx);
)"
R"(
)"
R"(            global char * qrow = (global char *) vt_q_void + hbase*(ulong)kv_pitch*(ulong)dv + (ulong) d * (ulong) kv_pitch;
)"
R"(            global half * drow = (global half *) vt_d_void + hbase*(ulong)nblk*(ulong)dv + (ulong) d * (ulong) nblk;
)"
R"(
)"
R"(            float v[FA_VT_TILE];
)"
R"(            float amax = 0.0f;
)"
R"(
)"
R"(            for (int i = 0; i < FA_VT_TILE; ++i) {
)"
R"(                v[i] = (float) tile[i][lid];
)"
R"(                amax = fmax(amax, fabs(v[i]));
)"
R"(            }
)"
R"(
)"
R"(            const float dq = amax / 127.0f;
)"
R"(            const float id = amax > 0.0f ? 127.0f / amax : 0.0f;
)"
R"(
)"
R"(            drow[k0 / FA_VT_TILE] = (half) dq;
)"
R"(
)"
R"(            for (int i = 0; i < FA_VT_TILE; ++i) {
)"
R"(                const int kv = k0 + i;
)"
R"(                if (kv < n_kv) {
)"
R"(                    qrow[kv] = (char) clamp((int) rint(v[i] * id), -127, 127);
)"
R"(                }
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
