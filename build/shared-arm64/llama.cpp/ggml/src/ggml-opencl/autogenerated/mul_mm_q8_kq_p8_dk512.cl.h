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
R"(#define KQ_DKC 256
)"
R"(
)"
R"(__attribute__((qcom_wave_pair_mode(1)))
)"
R"(kernel void kernel_mul_mm_q8_kq_p8_dk512(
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
R"(    // Reuse the 256-wide Q slice for the F32 softmax scores after the contraction.
)"
R"(    __local uint  sh_q [KQ_TN*KQ_DKC/4];
)"
R"(    __local half  sh_qd[KQ_TN][KQ_DKC/32];
)"
R"(    __local float * p8_lds = (__local float *)sh_q;
)"
R"(
)"
R"(    const size_t qbase = (size_t)head*n_q;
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
R"(        for (int c0 = 0; c0 < nblk; c0 += KQ_DKC/32) {
)"
R"(            const int cb = min(KQ_DKC/32, nblk - c0);
)"
R"(            barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(            for (int i = lid; i < KQ_TN*(KQ_DKC/16); i += KQ_WG) {
)"
R"(                const int t  = i / (KQ_DKC/16);
)"
R"(                const int u  = (i % (KQ_DKC/16)) * 4;
)"
R"(                const int qi = qn0 + t;
)"
R"(                uint4 v = (uint4)(0u);
)"
R"(                if (qi < n_q && u < cb*8) {
)"
R"(                    v = vload4(0, &qq[(qbase + qi)*nu + c0*8 + u]);
)"
R"(                }
)"
R"(                vstore4(v, 0, &sh_q[t*(KQ_DKC/4) + u]);
)"
R"(            }
)"
R"(            for (int i = lid; i < KQ_TN*(KQ_DKC/32); i += KQ_WG) {
)"
R"(                const int t  = i / (KQ_DKC/32);
)"
R"(                const int b  = i % (KQ_DKC/32);
)"
R"(                const int qi = qn0 + t;
)"
R"(                sh_qd[t][b] = (qi < n_q && b < cb) ? qd[(qbase + qi)*nblk + c0 + b] : (half)0.0f;
)"
R"(            }
)"
R"(            barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(            for (int b = 0; b < cb; ++b) {
)"
R"(                const uint4 w0 = vload4(0, &kq[kbase + (c0 + b)*8]);
)"
R"(                const uint4 w1 = vload4(0, &kq[kbase + (c0 + b)*8 + 4]);
)"
R"(                const float dks = (float)kd[kdbas + c0 + b];
)"
R"(
)"
R"(                #pragma unroll
)"
R"(                for (int t = 0; t < KQ_TN; ++t) {
)"
R"(                    const uint4 a0 = vload4(0, &sh_q[t*(KQ_DKC/4) + b*8]);
)"
R"(                    const uint4 a1 = vload4(0, &sh_q[t*(KQ_DKC/4) + b*8 + 4]);
)"
R"(                    int raw = 0;
)"
R"(                    raw = dot_acc_sat_4x8packed_ss_int(w0.s0, a0.s0, raw);
)"
R"(                    raw = dot_acc_sat_4x8packed_ss_int(w0.s1, a0.s1, raw);
)"
R"(                    raw = dot_acc_sat_4x8packed_ss_int(w0.s2, a0.s2, raw);
)"
R"(                    raw = dot_acc_sat_4x8packed_ss_int(w0.s3, a0.s3, raw);
)"
R"(                    raw = dot_acc_sat_4x8packed_ss_int(w1.s0, a1.s0, raw);
)"
R"(                    raw = dot_acc_sat_4x8packed_ss_int(w1.s1, a1.s1, raw);
)"
R"(                    raw = dot_acc_sat_4x8packed_ss_int(w1.s2, a1.s2, raw);
)"
R"(                    raw = dot_acc_sat_4x8packed_ss_int(w1.s3, a1.s3, raw);
)"
R"(                    acc[t] += dks * (float)sh_qd[t][b] * (float)raw;
)"
R"(                }
)"
R"(            }
)"
R"(        }
)"
R"(
)"
R"(        // Finish reading the Q slice before writing scores to the same local memory.
)"
R"(        const int kvblk0 = kv - lid;
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        #pragma unroll
)"
R"(        for (int t = 0; t < KQ_TN; ++t) {
)"
R"(            p8_lds[t*64 + lid] = acc[t];
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        {
)"
R"(            const int j = lid >> 1;
)"
R"(            const int b = lid & 1;
)"
R"(            const int n = qn0 + j;
)"
R"(            if (n < n_q) {
)"
R"(                const int kvb = kvblk0 + b*32;
)"
R"(                __local float * src = p8_lds + j*64 + b*32;
)"
R"(                const global half * mp = mrow + (size_t)n*mstride + kvb;
)"
R"(                half4  mh = vload4(0, mp);
)"
R"(                int    masked = any(as_ushort4(mh) == (ushort)0xfc00);
)"
R"(                float4 s = vload4(0, src)*scale + slope*convert_float4(mh);
)"
R"(                vstore4(s, 0, src);
)"
R"(                float amax = fmax(fmax(s.x, s.y), fmax(s.z, s.w));
)"
R"(                for (int c = 1; c < 8; ++c) {
)"
R"(                    mh = vload4(c, mp);
)"
R"(                    masked |= any(as_ushort4(mh) == (ushort)0xfc00);
)"
R"(                    s = vload4(c, src)*scale + slope*convert_float4(mh);
)"
R"(                    vstore4(s, c, src);
)"
R"(                    amax = fmax(amax, fmax(fmax(s.x, s.y), fmax(s.z, s.w)));
)"
R"(                }
)"
R"(                const size_t prow = qbase + n;
)"
R"(                const int    blk  = kvb >> 5;
)"
R"(                global uchar * qdst = qp + prow*(size_t)p_pitch + (size_t)kvb;
)"
R"(                float sum = 0.0f;
)"
R"(                // finite sentinel: the program builds with -cl-finite-math-only
)"
R"(                if (amax > -1.0e30f) {
)"
R"(                    for (int c = 0; c < 8; ++c) {
)"
R"(                        const float4 e = exp(vload4(c, src) - amax);
)"
R"(                        sum += (e.x + e.y) + (e.z + e.w);
)"
R"(                        vstore4(convert_uchar4_sat_rte(e*255.0f), c, qdst);
)"
R"(                    }
)"
R"(                    // A negative sum marks a block with both visible and -INF masked entries.
)"
R"(                    if (masked) {
)"
R"(                        sum = -sum;
)"
R"(                    }
)"
R"(                } else {
)"
R"(                    for (int c = 0; c < 8; ++c) {
)"
R"(                        vstore4((uchar4)(0), c, qdst);
)"
R"(                    }
)"
R"(                }
)"
R"(                bmax[prow*pblk + blk] = amax;
)"
R"(                bsum[prow*pblk + blk] = sum;
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
