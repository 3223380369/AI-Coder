R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(#ifdef cl_khr_integer_dot_product
)"
R"(#pragma OPENCL EXTENSION cl_khr_integer_dot_product : enable
)"
R"(#endif
)"
R"(
)"
R"(#define KQ_TN 32
)"
R"(#define KQ_MB 8
)"
R"(#define KQ_TM 64
)"
R"(#define KQ_WG 64
)"
R"(#define KQ_DK_MAX 256
)"
R"(
)"
R"(__attribute__((qcom_wave_pair_mode(1)))
)"
R"(kernel void kernel_mul_mm_q8_kq_p8(
)"
R"(        global const uint  * kq,        // K int8, [head_kv][n_kv][dk]   as packed uints
)"
R"(        global const half  * kd,        // K scales, [head_kv][n_kv][dk/32]
)"
R"(        global const uint  * qq,        // Q int8, [head][n_q][dk]       as packed uints
)"
R"(        global const half  * qd,        // Q scales, [head][n_q][dk/32]
)"
R"(        global       uchar * qp,        // u8 P, [head][n_q][p_pitch]
)"
R"(        global       float * bmax,      // per 32-row block max,          [head][n_q][p_pitch/32]
)"
R"(        global       float * bsum,      // per block sum of exp(s - bmax), [head][n_q][p_pitch/32]
)"
R"(        global const char  * mask,      // f16 [>=n_kv][n_q] view, row stride mask_nb1 bytes
)"
R"(        ulong                offset_mask,
)"
R"(        ulong                mask_nb1,
)"
R"(        float                scale,
)"
R"(        float                max_bias,
)"
R"(        float                m0,
)"
R"(        float                m1,
)"
R"(        int                  n_head_log2,
)"
R"(        int                  dk,
)"
R"(        int                  n_kv,
)"
R"(        int                  n_q,
)"
R"(        int                  n_head,
)"
R"(        int                  n_head_kv,
)"
R"(        int                  p_pitch     // bytes per P row, >= n_kv, multiple of 32
)"
R"() {
)"
R"(    const int lid  = get_local_id(0);
)"
R"(    const int gsz  = n_head / n_head_kv;
)"
R"(    const int g0   = get_group_id(0);
)"
R"(    const int head_kv = get_group_id(2);
)"
R"(    const int head = head_kv*gsz + (g0 % gsz);
)"
R"(    const int qn0  = (g0 / gsz) * KQ_TN;
)"
R"(    const int kv0  = get_group_id(1)*KQ_TM*KQ_MB + lid;
)"
R"(
)"
R"(    const int nblk = dk / 32;
)"
R"(    const int nu   = dk / 4;
)"
R"(
)"
R"(    __local uint  sh_q [KQ_TN][KQ_DK_MAX/4];
)"
R"(    __local half  sh_qd[KQ_TN][KQ_DK_MAX/32];
)"
R"(    __local float p8_lds[1024];
)"
R"(
)"
R"(    const size_t qbase = (size_t)head*n_q;
)"
R"(    for (int i = lid; i < KQ_TN*(KQ_DK_MAX/16); i += KQ_WG) {
)"
R"(        const int t = i / (KQ_DK_MAX/16);
)"
R"(        const int u = (i % (KQ_DK_MAX/16)) * 4;
)"
R"(        const int qi = qn0 + t;
)"
R"(        uint4 v = (uint4)(0u);
)"
R"(        if (qi < n_q && u < nu) {
)"
R"(            v = vload4(0, &qq[(qbase + qi)*nu + u]);
)"
R"(        }
)"
R"(        vstore4(v, 0, &sh_q[t][u]);
)"
R"(    }
)"
R"(    for (int i = lid; i < KQ_TN*(KQ_DK_MAX/32); i += KQ_WG) {
)"
R"(        const int t = i / (KQ_DK_MAX/32);
)"
R"(        const int b = i % (KQ_DK_MAX/32);
)"
R"(        const int qi = qn0 + t;
)"
R"(        sh_qd[t][b] = (qi < n_q && b < nblk) ? qd[(qbase + qi)*nblk + b] : (half)0.0f;
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    float slope = 1.0f;
)"
R"(    if (max_bias > 0.0f) {
)"
R"(        const float base = head < n_head_log2 ? m0 : m1;
)"
R"(        const int   ex   = head < n_head_log2 ? head + 1 : 2*(head - n_head_log2) + 1;
)"
R"(        slope = pow(base, ex);
)"
R"(    }
)"
R"(    global const half * mrow = (global const half *)(mask + offset_mask);
)"
R"(    const uint mstride = (uint)(mask_nb1 / 2);
)"
R"(    const int  pblk    = p_pitch / 32;
)"
R"(
)"
R"(    for (int m = 0; m < KQ_MB; ++m) {
)"
R"(        const int kv = kv0 + m*KQ_TM;
)"
R"(        if (kv - lid >= n_kv) {
)"
R"(            break; // uniform across the workgroup
)"
R"(        }
)"
R"(
)"
R"(        float acc[KQ_TN];
)"
R"(        #pragma unroll
)"
R"(        for (int t = 0; t < KQ_TN; ++t) {
)"
R"(            acc[t] = 0.0f;
)"
R"(        }
)"
R"(
)"
R"(        const int    kl    = min(kv, n_kv - 1);
)"
R"(        const size_t kbase = ((size_t)head_kv*n_kv + kl)*nu;
)"
R"(        const size_t kdbas = ((size_t)head_kv*n_kv + kl)*nblk;
)"
R"(
)"
R"(        for (int b = 0; b < nblk; ++b) {
)"
R"(            const uint4 w0 = vload4(0, &kq[kbase + b*8]);
)"
R"(            const uint4 w1 = vload4(0, &kq[kbase + b*8 + 4]);
)"
R"(            const float dks = (float)kd[kdbas + b];
)"
R"(
)"
R"(            #pragma unroll
)"
R"(            for (int t = 0; t < KQ_TN; ++t) {
)"
R"(                const uint4 a0 = vload4(0, &sh_q[t][b*8]);
)"
R"(                const uint4 a1 = vload4(0, &sh_q[t][b*8 + 4]);
)"
R"(                int raw = 0;
)"
R"(                raw = dot_acc_sat_4x8packed_ss_int(w0.s0, a0.s0, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_ss_int(w0.s1, a0.s1, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_ss_int(w0.s2, a0.s2, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_ss_int(w0.s3, a0.s3, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_ss_int(w1.s0, a1.s0, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_ss_int(w1.s1, a1.s1, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_ss_int(w1.s2, a1.s2, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_ss_int(w1.s3, a1.s3, raw);
)"
R"(                acc[t] += dks * (float)sh_qd[t][b] * (float)raw;
)"
R"(            }
)"
R"(        }
)"
R"(
)"
R"(        // Each lane owns one complete 32-row softmax block after the transpose.
)"
R"(        const int kvblk0 = kv - lid;
)"
R"(        #pragma unroll
)"
R"(        for (int half_ = 0; half_ < 2; ++half_) {
)"
R"(            barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(            #pragma unroll
)"
R"(            for (int j = 0; j < 16; ++j) {
)"
R"(                p8_lds[j*64 + lid] = acc[half_*16 + j];
)"
R"(            }
)"
R"(            barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(            if (lid < 32) {
)"
R"(                const int j = lid >> 1;
)"
R"(                const int b = lid & 1;
)"
R"(                const int n = qn0 + half_*16 + j;
)"
R"(                if (n < n_q) {
)"
R"(                    const int kvb = kvblk0 + b*32;
)"
R"(                    const __local float * src = p8_lds + j*64 + b*32;
)"
R"(                    float16 s0 = vload16(0, src);
)"
R"(                    float16 s1 = vload16(1, src);
)"
R"(                    const global half * mp = mrow + (size_t)n*mstride + kvb;
)"
R"(                    const half16  mh0 = vload16(0, mp);
)"
R"(                    const half16  mh1 = vload16(1, mp);
)"
R"(                    const float16 m0v = convert_float16(mh0);
)"
R"(                    const float16 m1v = convert_float16(mh1);
)"
R"(                    s0 = s0*scale + slope*m0v;
)"
R"(                    s1 = s1*scale + slope*m1v;
)"
R"(                    const float16 mx16 = fmax(s0, s1);
)"
R"(                    const float8  mx8  = fmax(mx16.lo, mx16.hi);
)"
R"(                    const float4  mx4  = fmax(mx8.lo, mx8.hi);
)"
R"(                    const float2  mx2  = fmax(mx4.lo, mx4.hi);
)"
R"(                    const float   amax = fmax(mx2.x, mx2.y);
)"
R"(                    const size_t prow = qbase + n;
)"
R"(                    const int    blk  = kvb >> 5;
)"
R"(                    float sum = 0.0f;
)"
R"(                    uchar16 q0 = (uchar16)(0);
)"
R"(                    uchar16 q1 = (uchar16)(0);
)"
R"(                    // finite sentinel: the program builds with -cl-finite-math-only
)"
R"(                    if (amax > -1.0e30f) {
)"
R"(                        const float16 e0 = exp(s0 - amax);
)"
R"(                        const float16 e1 = exp(s1 - amax);
)"
R"(                        const float16 a16 = e0 + e1;
)"
R"(                        const float8  a8  = a16.lo + a16.hi;
)"
R"(                        const float4  a4  = a8.lo + a8.hi;
)"
R"(                        const float2  a2  = a4.lo + a4.hi;
)"
R"(                        sum = a2.x + a2.y;
)"
R"(                        // A negative sum marks a block with both visible and -INF masked entries.
)"
R"(                        if (any(as_ushort16(mh0) == (ushort)0xfc00) || any(as_ushort16(mh1) == (ushort)0xfc00)) {
)"
R"(                            sum = -sum;
)"
R"(                        }
)"
R"(                        q0 = convert_uchar16_sat_rte(e0*255.0f);
)"
R"(                        q1 = convert_uchar16_sat_rte(e1*255.0f);
)"
R"(                    }
)"
R"(                    global uchar * qdst = qp + prow*(size_t)p_pitch + (size_t)kvb;
)"
R"(                    vstore16(q0, 0, qdst);
)"
R"(                    vstore16(q1, 1, qdst);
)"
R"(                    bmax[prow*pblk + blk] = amax;
)"
R"(                    bsum[prow*pblk + blk] = sum;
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
