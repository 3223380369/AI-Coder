R"(// Cooperative-K DP4A GEMM for 2 to 4 columns with Q4_K weights and Q8_1 activations.
)"
R"(// Named vector components avoid dynamic private-array indexing, which can cause register spills.
)"
R"(
)"
R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#ifdef cl_khr_integer_dot_product
)"
R"(#pragma OPENCL EXTENSION cl_khr_integer_dot_product : enable
)"
R"(#endif
)"
R"(
)"
R"(#define QK_K          256
)"
R"(#define K_SCALE_SIZE   12
)"
R"(
)"
R"(#ifndef COOPK_NSG
)"
R"(#define COOPK_NSG 4
)"
R"(#endif
)"
R"(#define COOPK_SG  64
)"
R"(
)"
R"(#ifndef COOPK_ROWS
)"
R"(#define COOPK_ROWS 4
)"
R"(#endif
)"
R"(#ifndef COOPK_COLS
)"
R"(#define COOPK_COLS 4
)"
R"(#endif
)"
R"(
)"
R"(#if COOPK_COLS == 4
)"
R"(typedef float4 coopk_accv;
)"
R"(typedef int4   coopk_dotv;
)"
R"(#define COOPK_CONVF convert_float4
)"
R"(#else
)"
R"(typedef float2 coopk_accv;
)"
R"(typedef int2   coopk_dotv;
)"
R"(#define COOPK_CONVF convert_float2
)"
R"(#endif
)"
R"(
)"
R"(// Expand four Q4_K nibbles into bytes for DP4A.
)"
R"(#define EXP4(u)  ( ((uint)((u) & 0x000Fu))        | \
)"
R"(                  (((uint)((u) & 0x00F0u)) << 4)  | \
)"
R"(                  (((uint)((u) & 0x0F00u)) << 8)  | \
)"
R"(                  (((uint)((u) & 0xF000u)) << 12) )
)"
R"(
)"
R"(#if COOPK_ROWS == 4
)"
R"(#define COOPK_DOT(ci, t)                                               \
)"
R"(    s0.s##ci = dot_acc_sat_4x8packed_ss_int(w0, A##ci.s##t, s0.s##ci); \
)"
R"(    s1.s##ci = dot_acc_sat_4x8packed_ss_int(w1, A##ci.s##t, s1.s##ci); \
)"
R"(    s2.s##ci = dot_acc_sat_4x8packed_ss_int(w2, A##ci.s##t, s2.s##ci); \
)"
R"(    s3.s##ci = dot_acc_sat_4x8packed_ss_int(w3, A##ci.s##t, s3.s##ci);
)"
R"(#else
)"
R"(#define COOPK_DOT(ci, t)                                               \
)"
R"(    s0.s##ci = dot_acc_sat_4x8packed_ss_int(w0, A##ci.s##t, s0.s##ci); \
)"
R"(    s1.s##ci = dot_acc_sat_4x8packed_ss_int(w1, A##ci.s##t, s1.s##ci);
)"
R"(#endif
)"
R"(
)"
R"(#if COOPK_COLS == 4
)"
R"(#define COOPK_DOTS_AT(t)  COOPK_DOT(0,t) COOPK_DOT(1,t) COOPK_DOT(2,t) COOPK_DOT(3,t)
)"
R"(#define COOPK_FOR_COLS(F) F(0) F(1) F(2) F(3)
)"
R"(#else
)"
R"(#define COOPK_DOTS_AT(t)  COOPK_DOT(0,t) COOPK_DOT(1,t)
)"
R"(#define COOPK_FOR_COLS(F) F(0) F(1)
)"
R"(#endif
)"
R"(
)"
R"(// The bin layout packs eight K values in each uint, with four nibbles in each 16-bit half.
)"
R"(// Since ku0 is a multiple of four, t / 2 selects the uint and t & 1 selects its half.
)"
R"(#ifdef COOPK_Q_BIN
)"
R"(#define COOPK_QBITS4(t) convert_ushort4(((t) & 1) ? (vload4(0, src0_q + row0 + ((ku0 >> 1) + ((t) >> 1)) * m) >> 16) \
)"
R"(                                                : (vload4(0, src0_q + row0 + ((ku0 >> 1) + ((t) >> 1)) * m) & 0xFFFFu))
)"
R"(#define COOPK_QBITS2(t) convert_ushort2(((t) & 1) ? (vload2(0, src0_q + row0 + ((ku0 >> 1) + ((t) >> 1)) * m) >> 16) \
)"
R"(                                                : (vload2(0, src0_q + row0 + ((ku0 >> 1) + ((t) >> 1)) * m) & 0xFFFFu))
)"
R"(#else
)"
R"(#define COOPK_QBITS4(t) vload4(0, src0_q + row0 + (ku0 + t) * m)
)"
R"(#define COOPK_QBITS2(t) vload2(0, src0_q + row0 + (ku0 + t) * m)
)"
R"(#endif
)"
R"(
)"
R"(#if COOPK_ROWS == 4
)"
R"(#define COOPK_KSTEP(t)              \
)"
R"(    {                               \
)"
R"(    ushort4 bits = COOPK_QBITS4(t); \
)"
R"(    const uint w0 = EXP4(bits.s0);  \
)"
R"(    const uint w1 = EXP4(bits.s1);  \
)"
R"(    const uint w2 = EXP4(bits.s2);  \
)"
R"(    const uint w3 = EXP4(bits.s3);  \
)"
R"(    COOPK_DOTS_AT(t)                \
)"
R"(    }
)"
R"(#else
)"
R"(#define COOPK_KSTEP(t)              \
)"
R"(    {                               \
)"
R"(    ushort2 bits = COOPK_QBITS2(t); \
)"
R"(    const uint w0 = EXP4(bits.s0);  \
)"
R"(    const uint w1 = EXP4(bits.s1);  \
)"
R"(    COOPK_DOTS_AT(t)                \
)"
R"(    }
)"
R"(#endif
)"
R"(
)"
R"(inline void get_scale_min_k4_c(int j, global const uchar * q, int stride,
)"
R"(                               uchar * d, uchar * m,
)"
R"(                               uchar mask_d6, uchar mask_d4, uchar mask_hi2) {
)"
R"(    if (j < 4) {
)"
R"(        *d = q[j*stride] & mask_d6;
)"
R"(        *m = q[(j + 4)*stride] & mask_d6;
)"
R"(    } else {
)"
R"(        *d = (q[(j + 4)*stride] & mask_d4) | ((q[(j - 4)*stride] >> 6) << 4);
)"
R"(        *m = (q[(j + 4)*stride] >>   4)    | ((q[(j    )*stride] >> 6) << 4);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(// Weights use the untiled Adreno noshuffle SoA layout; COOPK_Q_BIN selects uint-transposed q instead of ushort-transposed q.
)"
R"(// Q8_1 activation planes are K-major (K contiguous); no activation transpose is used.
)"
R"(kernel void kernel_gemm_coopk_q4_k_q8_1_dp4a(
)"
R"(#ifdef COOPK_Q_BIN
)"
R"(    global const uint   * src0_q,     // eight consecutive K nibbles per uint, [k/8][m]
)"
R"(#else
)"
R"(    global const ushort * src0_q,     // four consecutive K nibbles per ushort, [k/4][m]
)"
R"(#endif
)"
R"(    global const uchar  * src0_s,     // packed 6-bit scales/mins, [k/256][12][m]
)"
R"(    global const half   * src0_d,     // super-block scales, [k/256][m]
)"
R"(    global const half   * src0_dm,    // super-block mins, [k/256][m]
)"
R"(    global const uint   * src1_qa,    // four signed activation bytes per uint, [n][k/4]
)"
R"(    global const half   * src1_da,    // activation scales, [n][k/32]
)"
R"(    global const half   * src1_sa,    // scaled activation sums, [n][k/32]
)"
R"(    global float * dst,
)"
R"(    ulong offsetd,
)"
R"(    int m,
)"
R"(    int n,
)"
R"(    int k,
)"
R"(    int n_no_padding,
)"
R"(    uchar mask_d6,
)"
R"(    uchar mask_d4,
)"
R"(    uchar mask_hi2
)"
R"() {
)"
R"(    dst = (global float *)((global char *)dst + offsetd);
)"
R"(
)"
R"(    const int gx   = get_global_id(0);   // row group
)"
R"(    const int sg   = get_local_id(1);    // K-split subgroup
)"
R"(    const int lane = get_local_id(0);
)"
R"(
)"
R"(    const int row0 = gx * COOPK_ROWS;
)"
R"(    const int num_32blk = k / 32;
)"
R"(    const int k_u = k >> 2;              // K in uint (int8x4) units
)"
R"(    const int k_b = k >> 5;              // 32-blocks along K
)"
R"(
)"
R"(    // The host pads activations to COOPK_COLS; stores mask columns beyond n_no_padding.
)"
R"(    const int nl = n - 1;
)"
R"(    const int c0 = 0;
)"
R"(    const int c1 = (1 < n) ? 1 : nl;
)"
R"(#if COOPK_COLS >= 4
)"
R"(    const int c2 = (2 < n) ? 2 : nl;
)"
R"(    const int c3 = (3 < n) ? 3 : nl;
)"
R"(#endif
)"
R"(
)"
R"(    coopk_accv acc0 = (coopk_accv)(0.0f), acc1 = (coopk_accv)(0.0f);
)"
R"(#if COOPK_ROWS == 4
)"
R"(    coopk_accv acc2 = (coopk_accv)(0.0f), acc3 = (coopk_accv)(0.0f);
)"
R"(#endif
)"
R"(
)"
R"(    for (int blk = sg; blk < num_32blk; blk += COOPK_NSG) {
)"
R"(        const int i       = blk << 5;
)"
R"(        const int sb_idx  = blk >> 3;
)"
R"(        const int sub_idx = blk & 7;
)"
R"(
)"
R"(        global const uchar * sc = src0_s + sb_idx * K_SCALE_SIZE * m + row0;
)"
R"(        uchar sv0, mn0, sv1, mn1;
)"
R"(        get_scale_min_k4_c(sub_idx, sc + 0, m, &sv0, &mn0, mask_d6, mask_d4, mask_hi2);
)"
R"(        get_scale_min_k4_c(sub_idx, sc + 1, m, &sv1, &mn1, mask_d6, mask_d4, mask_hi2);
)"
R"(#if COOPK_ROWS == 4
)"
R"(        half4 dd  = vload4(0, src0_d  + row0 + sb_idx * m);
)"
R"(        half4 dmm = vload4(0, src0_dm + row0 + sb_idx * m);
)"
R"(        uchar sv2, mn2, sv3, mn3;
)"
R"(        get_scale_min_k4_c(sub_idx, sc + 2, m, &sv2, &mn2, mask_d6, mask_d4, mask_hi2);
)"
R"(        get_scale_min_k4_c(sub_idx, sc + 3, m, &sv3, &mn3, mask_d6, mask_d4, mask_hi2);
)"
R"(        const float sc2 = (float)dd.s2 * (float)sv2, mv2 = (float)dmm.s2 * (float)mn2;
)"
R"(        const float sc3 = (float)dd.s3 * (float)sv3, mv3 = (float)dmm.s3 * (float)mn3;
)"
R"(#else
)"
R"(        half2 dd  = vload2(0, src0_d  + row0 + sb_idx * m);
)"
R"(        half2 dmm = vload2(0, src0_dm + row0 + sb_idx * m);
)"
R"(#endif
)"
R"(        const float sc0 = (float)dd.s0 * (float)sv0, mv0 = (float)dmm.s0 * (float)mn0;
)"
R"(        const float sc1 = (float)dd.s1 * (float)sv1, mv1 = (float)dmm.s1 * (float)mn1;
)"
R"(
)"
R"(        // Q4_K scale and min values change every 32 K values.
)"
R"(        coopk_dotv s0 = (coopk_dotv)(0), s1 = (coopk_dotv)(0);
)"
R"(#if COOPK_ROWS == 4
)"
R"(        coopk_dotv s2 = (coopk_dotv)(0), s3 = (coopk_dotv)(0);
)"
R"(#endif
)"
R"(
)"
R"(        for (int uq = 0; uq < 2; ++uq) {
)"
R"(            const int ku0 = (i >> 2) + uq * 4;
)"
R"(
)"
R"(            uint4 A0 = vload4(0, src1_qa + (uint)c0 * k_u + ku0);
)"
R"(            uint4 A1 = vload4(0, src1_qa + (uint)c1 * k_u + ku0);
)"
R"(#if COOPK_COLS >= 4
)"
R"(            uint4 A2 = vload4(0, src1_qa + (uint)c2 * k_u + ku0);
)"
R"(            uint4 A3 = vload4(0, src1_qa + (uint)c3 * k_u + ku0);
)"
R"(#endif
)"
R"(            COOPK_KSTEP(0)
)"
R"(            COOPK_KSTEP(1)
)"
R"(            COOPK_KSTEP(2)
)"
R"(            COOPK_KSTEP(3)
)"
R"(        }
)"
R"(
)"
R"(        // Q4_K stores q * scale - min for each 32-value block.
)"
R"(        // src1_sa already includes the activation scale, so the min term needs no extra factor of da.
)"
R"(        coopk_accv da, sa;
)"
R"(        da.s0 = (float)src1_da[c0*k_b + blk];  sa.s0 = (float)src1_sa[c0*k_b + blk];
)"
R"(        da.s1 = (float)src1_da[c1*k_b + blk];  sa.s1 = (float)src1_sa[c1*k_b + blk];
)"
R"(#if COOPK_COLS >= 4
)"
R"(        da.s2 = (float)src1_da[c2*k_b + blk];  sa.s2 = (float)src1_sa[c2*k_b + blk];
)"
R"(        da.s3 = (float)src1_da[c3*k_b + blk];  sa.s3 = (float)src1_sa[c3*k_b + blk];
)"
R"(#endif
)"
R"(
)"
R"(        acc0 += sc0 * da * COOPK_CONVF(s0) - mv0 * sa;
)"
R"(        acc1 += sc1 * da * COOPK_CONVF(s1) - mv1 * sa;
)"
R"(#if COOPK_ROWS == 4
)"
R"(        acc2 += sc2 * da * COOPK_CONVF(s2) - mv2 * sa;
)"
R"(        acc3 += sc3 * da * COOPK_CONVF(s3) - mv3 * sa;
)"
R"(#endif
)"
R"(    }
)"
R"(
)"
R"(    // Reuse one local buffer for all rows; the first barrier protects the previous row's reads.
)"
R"(    local coopk_accv reduceLM[COOPK_SG * (COOPK_NSG - 1)];
)"
R"(    coopk_accv out0 = (coopk_accv)(0.0f), out1 = (coopk_accv)(0.0f);
)"
R"(#if COOPK_ROWS == 4
)"
R"(    coopk_accv out2 = (coopk_accv)(0.0f), out3 = (coopk_accv)(0.0f);
)"
R"(#endif
)"
R"(
)"
R"(#define COOPK_REDUCE(accv, outv)                                   \
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);                                  \
)"
R"(    if (sg > 0) { reduceLM[(sg - 1) * COOPK_SG + lane] = (accv); } \
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);                                  \
)"
R"(    if (sg == 0) {                                                 \
)"
R"(        coopk_accv sum = (accv);                                   \
)"
R"(        for (int s = 0; s < COOPK_NSG - 1; s++) {                  \
)"
R"(            sum += reduceLM[s * COOPK_SG + lane];                  \
)"
R"(        }                                                          \
)"
R"(        (outv) = sum;                                              \
)"
R"(    }
)"
R"(
)"
R"(    COOPK_REDUCE(acc0, out0)
)"
R"(    COOPK_REDUCE(acc1, out1)
)"
R"(#if COOPK_ROWS == 4
)"
R"(    COOPK_REDUCE(acc2, out2)
)"
R"(    COOPK_REDUCE(acc3, out3)
)"
R"(#endif
)"
R"(
)"
R"(#undef COOPK_REDUCE
)"
R"(
)"
R"(#if COOPK_ROWS == 4
)"
R"(#define COOPK_STORE_COL(ci)                                                              \
)"
R"(    if (idx < m*n_no_padding) {                                                          \
)"
R"(        vstore4((float4)(out0.s##ci, out1.s##ci, out2.s##ci, out3.s##ci), 0, dst + idx); \
)"
R"(        idx += m;                                                                        \
)"
R"(    }
)"
R"(#else
)"
R"(#define COOPK_STORE_COL(ci)                                      \
)"
R"(    if (idx < m*n_no_padding) {                                  \
)"
R"(        vstore2((float2)(out0.s##ci, out1.s##ci), 0, dst + idx); \
)"
R"(        idx += m;                                                \
)"
R"(    }
)"
R"(#endif
)"
R"(
)"
R"(    if (sg == 0) {
)"
R"(        int idx = row0;
)"
R"(        COOPK_FOR_COLS(COOPK_STORE_COL)
)"
R"(    }
)"
R"(
)"
R"(#undef COOPK_STORE_COL
)"
R"(}
)"
