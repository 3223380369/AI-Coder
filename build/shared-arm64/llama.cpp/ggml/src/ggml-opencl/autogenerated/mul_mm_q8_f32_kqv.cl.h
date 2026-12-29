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
R"(// Multiply U8 P by S8 V^T, with one scale per 32 KV entries.
)"
R"(// Group query heads by KV head to share V^T in L2.
)"
R"(// The packed dot takes the V word (registers) first: swapped operands miscompile on Adreno.
)"
R"(
)"
R"(#define KQV_TM 64   // d rows per workgroup, one per lane
)"
R"(#ifndef KQV_TN
)"
R"(#define KQV_TN 32   // queries per workgroup, all owned by every lane
)"
R"(#endif
)"
R"(#ifndef KQV_NB
)"
R"(#define KQV_NB 8    // 32-blocks of P staged per barrier
)"
R"(#endif
)"
R"(#define KQV_WG 64
)"
R"(
)"
R"(__attribute__((qcom_wave_pair_mode(1)))
)"
R"(kernel void kernel_mul_mm_q8_f32_kqv(
)"
R"(        global const uint  * vq,        // V^T int8, [head_kv][dv][kv_pitch]     as packed uints
)"
R"(        ulong                off_vq,
)"
R"(        global const half  * vd,        // V^T scales, [head_kv][dv][kv_pitch/32]
)"
R"(        ulong                off_vd,
)"
R"(        global const uint  * pq,        // P u8,     [head][n_q][kv_pitch]       as packed uints
)"
R"(        ulong                off_pq,
)"
R"(        global const float * pd,        // P scales f32, [head][n_q][kv_pitch/32]
)"
R"(        ulong                off_pd,
)"
R"(        global       float * dst,       // [head][n_q][dv]
)"
R"(        ulong                off_dst,
)"
R"(        int                  dv,
)"
R"(        int                  n_kv,
)"
R"(        int                  n_q,
)"
R"(        int                  n_head,
)"
R"(        int                  n_head_kv,
)"
R"(        int                  kv_pitch,   // bytes per V^T row and per P row, >= n_kv, multiple of 32
)"
R"(        global const char  * v,
)"
R"(        ulong                off_v,
)"
R"(        ulong                v_nb1,
)"
R"(        ulong                v_nb2
)"
R"() {
)"
R"(    vq  = (global const uint  *)((global const char *)vq  + off_vq);
)"
R"(    vd  = (global const half  *)((global const char *)vd  + off_vd);
)"
R"(    pq  = (global const uint  *)((global const char *)pq  + off_pq);
)"
R"(    pd  = (global const float *)((global const char *)pd  + off_pd);
)"
R"(    dst = (global       float *)((global const char *)dst + off_dst);
)"
R"(
)"
R"(    const int lid  = get_local_id(0);
)"
R"(    const int gsz  = n_head / n_head_kv;            // query heads per KV head
)"
R"(    const int g1   = get_group_id(1);
)"
R"(    const int head_kv = get_group_id(2);
)"
R"(    const int head = head_kv*gsz + (g1 % gsz);
)"
R"(    const int qn0  = (g1 / gsz) * KQV_TN;           // first query of this tile
)"
R"(    const int d    = get_group_id(0)*KQV_TM + lid;  // this lane's d row
)"
R"(
)"
R"(    const int nblk = n_kv / 32;                     // dispatch guarantees n_kv % 32 == 0
)"
R"(    const int nu   = kv_pitch / 4;                  // uints per row
)"
R"(    const int nbp  = kv_pitch / 32;                 // scales per row
)"
R"(
)"
R"(    __local uint  sh_pq[KQV_TN][KQV_NB][8];
)"
R"(    __local float sh_pd[KQV_TN][KQV_NB];
)"
R"(
)"
R"(    float acc[KQV_TN];
)"
R"(    #pragma unroll
)"
R"(    for (int t = 0; t < KQV_TN; ++t) {
)"
R"(        acc[t] = 0.0f;
)"
R"(    }
)"
R"(
)"
R"(    const int    dl    = min(d, dv - 1);            // clamp so a tail lane loads in bounds
)"
R"(    const size_t vbase = ((size_t)head_kv*dv + dl)*nu;
)"
R"(    const size_t vdbas = ((size_t)head_kv*dv + dl)*nbp;
)"
R"(    const size_t pbase = (size_t)head*n_q;
)"
R"(
)"
R"(    // Per query, the mixed blocks for the tail below and their scales (last, first).
)"
R"(    // The barriers of the main loop publish them (nblk >= 1).
)"
R"(    __local int2   sh_bnd[KQV_TN];
)"
R"(    __local float2 sh_bsc[KQV_TN];
)"
R"(    if (lid < KQV_TN) {
)"
R"(        const int qi  = qn0 + lid;
)"
R"(        int2      bnd = (int2)(0, -1);
)"
R"(        float2    bsc = (float2)(0.0f);
)"
R"(        if (qi < n_q) {
)"
R"(            const global float * pr = pd + (pbase + qi)*nbp;
)"
R"(            bnd = vload2(0, (const global int *)(pr + nblk));
)"
R"(            if (bnd.y >= 0) {
)"
R"(                bsc = (float2)(pr[bnd.y], pr[bnd.x < 0 ? -1 - bnd.x : bnd.x]);
)"
R"(            }
)"
R"(        }
)"
R"(        sh_bnd[lid] = bnd;
)"
R"(        sh_bsc[lid] = bsc;
)"
R"(    }
)"
R"(
)"
R"(    for (int bg = 0; bg < nblk; bg += KQV_NB) {
)"
R"(        const int nb_here = min(KQV_NB, nblk - bg);
)"
R"(
)"
R"(        // stage P: each (query, block) is 8 uints = two 16-byte loads
)"
R"(        for (int i = lid; i < KQV_TN*KQV_NB*2; i += KQV_WG) {
)"
R"(            const int t  = i / (KQV_NB*2);
)"
R"(            const int bb = (i / 2) % KQV_NB;
)"
R"(            const int h  = (i & 1) * 4;
)"
R"(            const int qi = qn0 + t;
)"
R"(            uint4 v = (uint4)(0u);
)"
R"(            if (qi < n_q && bb < nb_here) {
)"
R"(                v = vload4(0, &pq[(pbase + qi)*nu + (size_t)(bg + bb)*8 + h]);
)"
R"(            }
)"
R"(            vstore4(v, 0, &sh_pq[t][bb][h]);
)"
R"(        }
)"
R"(        for (int i = lid; i < KQV_TN*KQV_NB; i += KQV_WG) {
)"
R"(            const int t  = i / KQV_NB;
)"
R"(            const int bb = i % KQV_NB;
)"
R"(            const int qi = qn0 + t;
)"
R"(            // a negative scale marks a mixed block, which the tail below sums from the F16 V
)"
R"(            sh_pd[t][bb] = (qi < n_q && bb < nb_here)
)"
R"(                ? fmax(pd[(pbase + qi)*nbp + bg + bb], 0.0f) : 0.0f;
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(        for (int bb = 0; bb < nb_here; ++bb) {
)"
R"(            const uint4 w0 = vload4(0, &vq[vbase + (size_t)(bg + bb)*8]);
)"
R"(            const uint4 w1 = vload4(0, &vq[vbase + (size_t)(bg + bb)*8 + 4]);
)"
R"(            const float dvs = (float)vd[vdbas + bg + bb];
)"
R"(
)"
R"(            #pragma unroll
)"
R"(            for (int t = 0; t < KQV_TN; ++t) {
)"
R"(                const uint4 a0 = vload4(0, &sh_pq[t][bb][0]);
)"
R"(                const uint4 a1 = vload4(0, &sh_pq[t][bb][4]);
)"
R"(                int raw = 0;
)"
R"(                raw = dot_acc_sat_4x8packed_su_int(w0.s0, a0.s0, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_su_int(w0.s1, a0.s1, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_su_int(w0.s2, a0.s2, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_su_int(w0.s3, a0.s3, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_su_int(w1.s0, a1.s0, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_su_int(w1.s1, a1.s1, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_su_int(w1.s2, a1.s2, raw);
)"
R"(                raw = dot_acc_sat_4x8packed_su_int(w1.s3, a1.s3, raw);
)"
R"(                acc[t] += dvs * sh_pd[t][bb] * (float)raw;
)"
R"(            }
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    }
)"
R"(
)"
R"(    if (d >= dv) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    // dst is [head][n_q][dv] with dv contiguous, so the 64 lanes of a d-block write contiguously
)"
R"(    #pragma unroll
)"
R"(    for (int t = 0; t < KQV_TN; ++t) {
)"
R"(        const int qi = qn0 + t;
)"
R"(        if (qi < n_q) {
)"
R"(            dst[(pbase + qi)*dv + d] = acc[t];
)"
R"(        }
)"
R"(    }
)"
R"(
)"
R"(    // A negative scale marks a block with both visible and masked KV entries. Its S8 V scale may
)"
R"(    // come from masked values, so the block is summed again from the F16 V. The fixup stores the
)"
R"(    // first and last such block per row, with first as -1 - first when more lie between them.
)"
R"(    // Consecutive queries share these blocks, so each pass keeps the V column it loaded last.
)"
R"(    const global char * vcol = v + off_v + head_kv*v_nb2 + (size_t)d*sizeof(half);
)"
R"(    const int           nt   = min(KQV_TN, n_q - qn0);
)"
R"(    for (int pass = 0; pass < 2; ++pass) {
)"
R"(        int   cb = -1;
)"
R"(        float vc[32];
)"
R"(        for (int t = 0; t < nt; ++t) {
)"
R"(            const int2 bnd   = sh_bnd[t];
)"
R"(            const int  first = bnd.x < 0 ? -1 - bnd.x : bnd.x;
)"
R"(            const int  last  = bnd.y;
)"
R"(            if (last < 0) {
)"
R"(                continue;
)"
R"(            }
)"
R"(            // pass 0: the last block; pass 1: the first block, and the ones between when flagged
)"
R"(            const int    b0  = pass == 0 ? last : first;
)"
R"(            const int    b1  = pass == 0 ? last : (bnd.x < 0 ? last - 1 : (first < last ? first : -1));
)"
R"(            const size_t row = pbase + qn0 + t;
)"
R"(            float corr = 0.0f;
)"
R"(            for (int b = b0; b <= b1; ++b) {
)"
R"(                const float sc = b == last ? sh_bsc[t].x : b == first ? sh_bsc[t].y : pd[row*nbp + b];
)"
R"(                if (sc < 0.0f) {
)"
R"(                    if (b != cb) {
)"
R"(                        #pragma unroll
)"
R"(                        for (int j = 0; j < 32; ++j) {
)"
R"(                            const global ushort * h = (const global ushort *)(vcol + ((size_t)b*32 + j)*v_nb1);
)"
R"(                            // masked entries have zero P, but a stale cell may hold inf or nan
)"
R"(                            vc[j] = (h[0] & 0x7c00) == 0x7c00 ? 0.0f : vload_half(0, (const global half *) h);
)"
R"(                        }
)"
R"(                        cb = b;
)"
R"(                    }
)"
R"(                    const global uint * pw = pq + row*nu + (size_t)b*8;
)"
R"(                    float part = 0.0f;
)"
R"(                    #pragma unroll
)"
R"(                    for (int j = 0; j < 8; ++j) {
)"
R"(                        part += dot(convert_float4(as_uchar4(pw[j])),
)"
R"(                                    (float4)(vc[4*j], vc[4*j + 1], vc[4*j + 2], vc[4*j + 3]));
)"
R"(                    }
)"
R"(                    corr -= sc * part;
)"
R"(                }
)"
R"(            }
)"
R"(            if (corr != 0.0f) {
)"
R"(                dst[row*dv + d] += corr;
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
