R"(// Cooperative-K DP4A GEMM for 2 to 4 columns with Q6_K weights and Q8_1 activations.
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
R"(// Combine low nibbles and high bits, subtract 32, and pack four signed bytes for DP4A.
)"
R"(#define EXP6(l, h, mf, mc)                                                                    \
)"
R"(    ( (((uint)((int)((( (l)        & 0x000Fu) | (((h) & 0x03u) << 4)) - 32) & 0xFF)))         \
)"
R"(    | (((uint)((int)(((((l) & 0x00F0u) >> 4)  | (((h) & 0x0Cu) << 2)) - 32) & 0xFF)) <<  8)   \
)"
R"(    | (((uint)((int)(((((l) & 0x0F00u) >> 8)  |  ((h) & 0x30u))       - 32) & 0xFF)) << 16)   \
)"
R"(    | (((uint)((int)(((((l) & (mf))   >> 12)  | (((h) & (mc)) >> 2))  - 32) & 0xFF)) << 24) )
)"
R"(
)"
R"(#if COOPK_ROWS == 4
)"
R"(#define COOPK_DOT(ci, t)                                               \
)"
R"(    d0.s##ci = dot_acc_sat_4x8packed_ss_int(w0, A##ci.s##t, d0.s##ci); \
)"
R"(    d1.s##ci = dot_acc_sat_4x8packed_ss_int(w1, A##ci.s##t, d1.s##ci); \
)"
R"(    d2.s##ci = dot_acc_sat_4x8packed_ss_int(w2, A##ci.s##t, d2.s##ci); \
)"
R"(    d3.s##ci = dot_acc_sat_4x8packed_ss_int(w3, A##ci.s##t, d3.s##ci);
)"
R"(#else
)"
R"(#define COOPK_DOT(ci, t)                                               \
)"
R"(    d0.s##ci = dot_acc_sat_4x8packed_ss_int(w0, A##ci.s##t, d0.s##ci); \
)"
R"(    d1.s##ci = dot_acc_sat_4x8packed_ss_int(w1, A##ci.s##t, d1.s##ci);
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
R"(#if COOPK_ROWS == 4
)"
R"(#define COOPK_KSTEP(t)                                      \
)"
R"(    {                                                       \
)"
R"(    ushort4 bl = vload4(0, src0_ql + row0 + (ku0 + t) * m); \
)"
R"(    uchar4  bh = vload4(0, src0_qh + row0 + (ku0 + t) * m); \
)"
R"(    const uint w0 = EXP6(bl.s0, bh.s0, mask_f000, mask_c0); \
)"
R"(    const uint w1 = EXP6(bl.s1, bh.s1, mask_f000, mask_c0); \
)"
R"(    const uint w2 = EXP6(bl.s2, bh.s2, mask_f000, mask_c0); \
)"
R"(    const uint w3 = EXP6(bl.s3, bh.s3, mask_f000, mask_c0); \
)"
R"(    COOPK_DOTS_AT(t)                                        \
)"
R"(    }
)"
R"(#else
)"
R"(#define COOPK_KSTEP(t)                                      \
)"
R"(    {                                                       \
)"
R"(    ushort2 bl = vload2(0, src0_ql + row0 + (ku0 + t) * m); \
)"
R"(    uchar2  bh = vload2(0, src0_qh + row0 + (ku0 + t) * m); \
)"
R"(    const uint w0 = EXP6(bl.s0, bh.s0, mask_f000, mask_c0); \
)"
R"(    const uint w1 = EXP6(bl.s1, bh.s1, mask_f000, mask_c0); \
)"
R"(    COOPK_DOTS_AT(t)                                        \
)"
R"(    }
)"
R"(#endif
)"
R"(
)"
R"(// Weights use the untiled Adreno noshuffle SoA layout, with the output row contiguous in each plane.
)"
R"(// Q8_1 activation planes are K-major (K contiguous); no activation transpose is used.
)"
R"(kernel void kernel_gemm_coopk_q6_k_q8_1_dp4a(
)"
R"(    global const ushort * src0_ql,    // four consecutive low nibbles per ushort, [k/4][m]
)"
R"(    global const uchar  * src0_qh,    // four consecutive high 2-bit codes per uchar, [k/4][m]
)"
R"(    global const ushort * src0_s,     // two signed int8 scales per ushort, [k/32][m]
)"
R"(    global const half   * src0_d,     // super-block scales, [k/256][m]
)"
R"(    global const uint   * src1_qa,    // four signed activation bytes per uint, [n][k/4]
)"
R"(    global const half   * src1_da,    // activation scales, [n][k/32]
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
R"(    ushort mask_f000,
)"
R"(    uchar  mask_c0
)"
R"() {
)"
R"(    dst = (global float *)((global char *)dst + offsetd);
)"
R"(
)"
R"(    const int gx   = get_global_id(0);
)"
R"(    const int sg   = get_local_id(1);
)"
R"(    const int lane = get_local_id(0);
)"
R"(
)"
R"(    const int row0 = gx * COOPK_ROWS;
)"
R"(    const int num_32blk = k / 32;
)"
R"(    const int k_u = k >> 2;
)"
R"(    const int k_b = k >> 5;
)"
R"(
)"
R"(    // The host pads activations to COOPK_COLS; stores mask columns beyond n_no_padding.
)"
R"(    const int c0 = 0, c1 = 1;
)"
R"(#if COOPK_COLS == 4
)"
R"(    const int c2 = 2, c3 = 3;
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
R"(        const int i = blk << 5;
)"
R"(
)"
R"(        // Each ushort packs two signed scale bytes, one for each 16-value half of this 32-value block.
)"
R"(        // The half-precision super-block scale is shared by 256 K values.
)"
R"(        ushort4 spk = vload4(0, src0_s + row0 + blk * m);
)"
R"(        half4   scd = vload4(0, src0_d + row0 + (i >> 8) * m);
)"
R"(
)"
R"(        coopk_accv da;
)"
R"(        da.s0 = (float)src1_da[c0*k_b + blk];
)"
R"(        da.s1 = (float)src1_da[c1*k_b + blk];
)"
R"(#if COOPK_COLS == 4
)"
R"(        da.s2 = (float)src1_da[c2*k_b + blk];
)"
R"(        da.s3 = (float)src1_da[c3*k_b + blk];
)"
R"(#endif
)"
R"(
)"
R"(        // Apply each signed weight scale to its 16-value dot product.
)"
R"(        for (int half_idx = 0; half_idx < 2; ++half_idx) {
)"
R"(            const int ku0 = (i >> 2) + half_idx * 4;
)"
R"(
)"
R"(            coopk_dotv d0 = (coopk_dotv)(0), d1 = (coopk_dotv)(0);
)"
R"(#if COOPK_ROWS == 4
)"
R"(            coopk_dotv d2 = (coopk_dotv)(0), d3 = (coopk_dotv)(0);
)"
R"(#endif
)"
R"(            uint4 A0 = vload4(0, src1_qa + (uint)c0 * k_u + ku0);
)"
R"(            uint4 A1 = vload4(0, src1_qa + (uint)c1 * k_u + ku0);
)"
R"(#if COOPK_COLS == 4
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
R"(
)"
R"(            const float s0f = (float)(half_idx ? as_char2(spk.s0).s1 : as_char2(spk.s0).s0) * (float)scd.s0;
)"
R"(            const float s1f = (float)(half_idx ? as_char2(spk.s1).s1 : as_char2(spk.s1).s0) * (float)scd.s1;
)"
R"(            acc0 += s0f * da * COOPK_CONVF(d0);
)"
R"(            acc1 += s1f * da * COOPK_CONVF(d1);
)"
R"(#if COOPK_ROWS == 4
)"
R"(            const float s2f = (float)(half_idx ? as_char2(spk.s2).s1 : as_char2(spk.s2).s0) * (float)scd.s2;
)"
R"(            const float s3f = (float)(half_idx ? as_char2(spk.s3).s1 : as_char2(spk.s3).s0) * (float)scd.s3;
)"
R"(            acc2 += s2f * da * COOPK_CONVF(d2);
)"
R"(            acc3 += s3f * da * COOPK_CONVF(d3);
)"
R"(#endif
)"
R"(        }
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
