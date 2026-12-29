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
R"(#define COK_SG   64
)"
R"(#define COK_ROWS 4
)"
R"(
)"
R"(#define COK_PACK4(a, b, c, e) \
)"
R"(    ( ((uint)(a) & 0xFFu) | (((uint)(b) & 0xFFu) << 8) \
)"
R"(    | (((uint)(c) & 0xFFu) << 16) | (((uint)(e) & 0xFFu) << 24) )
)"
R"(
)"
R"(// Pack (0, 2, 1, 3) K bytes and store scales plus both 16-value sums at width eight.
)"
R"(kernel void kernel_quant_a_q8_1_k4h(
)"
R"(    global const float * src,
)"
R"(    global uint        * qa,
)"
R"(    global half        * ds,
)"
R"(    ulong offset_src,
)"
R"(    int total_blocks,
)"
R"(    int k_b
)"
R"() {
)"
R"(    const int blk = get_global_id(0);
)"
R"(    if (blk >= 8 * k_b) {
)"
R"(        return;
)"
R"(    }
)"
R"(    const int col = blk / k_b;
)"
R"(    const int b = blk % k_b;
)"
R"(    if (blk >= total_blocks) {
)"
R"(        vstore8((uint8)(0), 0, qa + blk * 8);
)"
R"(        ds[(3 * b) * 8 + col] = (half)0;
)"
R"(        ds[(3 * b + 1) * 8 + col] = (half)0;
)"
R"(        ds[(3 * b + 2) * 8 + col] = (half)0;
)"
R"(        return;
)"
R"(    }
)"
R"(    src = (global const float *)((global const char *)src + offset_src);
)"
R"(    const int base = blk * 32;
)"
R"(
)"
R"(    float v[32];
)"
R"(    float amax = 0.0f;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 32; ++i) {
)"
R"(        v[i] = src[base + i];
)"
R"(        amax = fmax(amax, fabs(v[i]));
)"
R"(    }
)"
R"(
)"
R"(    const float d  = amax / 127.0f;
)"
R"(    const float id = (amax > 0.0f) ? (127.0f / amax) : 0.0f;
)"
R"(
)"
R"(    int q[32];
)"
R"(    int sum_lo = 0, sum_hi = 0;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 16; ++i) {
)"
R"(        q[i] = (int)rint(v[i] * id);
)"
R"(        sum_lo += q[i];
)"
R"(    }
)"
R"(    #pragma unroll
)"
R"(    for (int i = 16; i < 32; ++i) {
)"
R"(        q[i] = (int)rint(v[i] * id);
)"
R"(        sum_hi += q[i];
)"
R"(    }
)"
R"(
)"
R"(    uint8 out;
)"
R"(    out.s0 = COK_PACK4(q[ 0], q[ 2], q[ 1], q[ 3]);
)"
R"(    out.s1 = COK_PACK4(q[ 4], q[ 6], q[ 5], q[ 7]);
)"
R"(    out.s2 = COK_PACK4(q[ 8], q[10], q[ 9], q[11]);
)"
R"(    out.s3 = COK_PACK4(q[12], q[14], q[13], q[15]);
)"
R"(    out.s4 = COK_PACK4(q[16], q[18], q[17], q[19]);
)"
R"(    out.s5 = COK_PACK4(q[20], q[22], q[21], q[23]);
)"
R"(    out.s6 = COK_PACK4(q[24], q[26], q[25], q[27]);
)"
R"(    out.s7 = COK_PACK4(q[28], q[30], q[29], q[31]);
)"
R"(    vstore8(out, 0, qa + blk * 8);
)"
R"(
)"
R"(    ds[(3 * b)     * 8 + col] = (half)d;
)"
R"(    ds[(3 * b + 1) * 8 + col] = (half)(d * (float)sum_lo);
)"
R"(    ds[(3 * b + 2) * 8 + col] = (half)(d * (float)sum_hi);
)"
R"(}
)"
R"(
)"
R"(// Cast before shifting to keep all four K values on Adreno compilers.
)"
R"(#define COK_LO(u) (((uint)(u) | ((uint)(ushort)((u) >> 4) << 16)) & 0x0F0F0F0Fu)
)"
R"(#define COK_HI(h) ((((((uint)(h)) & 0x33u) * 0x110u) & 0x3030u) | (((((uint)(h)) & 0xCCu) * 0x440000u) & 0x30300000u))
)"
R"(
)"
R"(#define COK_UNPACK(r) \
)"
R"(    const uint w0_##r = COK_LO(bl0.s##r) | COK_HI(bh0.s##r); \
)"
R"(    const uint w1_##r = COK_LO(bl1.s##r) | COK_HI(bh1.s##r); \
)"
R"(    const uint w2_##r = COK_LO(bl2.s##r) | COK_HI(bh2.s##r); \
)"
R"(    const uint w3_##r = COK_LO(bl3.s##r) | COK_HI(bh3.s##r);
)"
R"(
)"
R"(#define COK_DOT_RC(r, c) \
)"
R"(    d##r.s##c = dot_acc_sat_4x8packed_ss_int(w0_##r, A.s0, d##r.s##c); \
)"
R"(    d##r.s##c = dot_acc_sat_4x8packed_ss_int(w1_##r, A.s1, d##r.s##c); \
)"
R"(    d##r.s##c = dot_acc_sat_4x8packed_ss_int(w2_##r, A.s2, d##r.s##c); \
)"
R"(    d##r.s##c = dot_acc_sat_4x8packed_ss_int(w3_##r, A.s3, d##r.s##c);
)"
R"(
)"
R"(#define COK_DOT_COL(c, t) \
)"
R"(    { const uint4 A = read_imageui(src1_qa, (c) * k_t + (t)); \
)"
R"(      COK_DOT_RC(0, c) COK_DOT_RC(1, c) COK_DOT_RC(2, c) COK_DOT_RC(3, c) }
)"
R"(
)"
R"(kernel void kernel_gemm_coopk_q6_k_q8_1_dp4a_bin_c8(
)"
R"(    global const uint   * src0_ql,
)"
R"(    global const uint   * src0_qh,
)"
R"(    global const ushort * src0_s,
)"
R"(    global const half   * src0_d,
)"
R"(    read_only image1d_buffer_t src1_qa,
)"
R"(    read_only image1d_buffer_t src1_ds,
)"
R"(    global float * dst,
)"
R"(    ulong offsetd,
)"
R"(    int m,
)"
R"(    int k,
)"
R"(    int n_no_padding,
)"
R"(    uchar  mask_c0,
)"
R"(    int ksplit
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
R"(    const int ks   = get_group_id(1);
)"
R"(
)"
R"(    const bool live = gx * COK_ROWS < m;
)"
R"(    const int  row0 = live ? gx * COK_ROWS : m - COK_ROWS;
)"
R"(    const int num_32blk = k / 32;
)"
R"(    const int k_t = k >> 4;
)"
R"(    const int fence = (int)(mask_c0 >> 6) - 3;
)"
R"(
)"
R"(    const int nslice = ksplit * COOPK_NSG;
)"
R"(    const int b_beg  = ks * COOPK_NSG + sg;
)"
R"(
)"
R"(    float8 acc0 = (float8)(0.0f), acc1 = (float8)(0.0f);
)"
R"(    float8 acc2 = (float8)(0.0f), acc3 = (float8)(0.0f);
)"
R"(
)"
R"(    for (int bg = b_beg; bg * 8 < num_32blk; bg += nslice) {
)"
R"(        ushort8 sr0 = vload8(0, src0_s + (row0 + 0) * num_32blk + bg * 8);
)"
R"(        ushort8 sr1 = vload8(0, src0_s + (row0 + 1) * num_32blk + bg * 8);
)"
R"(        ushort8 sr2 = vload8(0, src0_s + (row0 + 2) * num_32blk + bg * 8);
)"
R"(        ushort8 sr3 = vload8(0, src0_s + (row0 + 3) * num_32blk + bg * 8);
)"
R"(        for (int jb = 0; jb < 8; ++jb) {
)"
R"(            const int blk = bg * 8 + jb;
)"
R"(            const ushort4 spk = (ushort4)(sr0.s0, sr1.s0, sr2.s0, sr3.s0);
)"
R"(            sr0 = sr0.s12345670; sr1 = sr1.s12345670; sr2 = sr2.s12345670; sr3 = sr3.s12345670;
)"
R"(            const half4   scd = vload4(0, src0_d + row0 + (blk >> 3) * m);
)"
R"(            const float8  da  = convert_float8(as_half8(read_imageui(src1_ds, 3 * blk)));
)"
R"(
)"
R"(            for (int h = 0; h < 2; ++h) {
)"
R"(                const int g0 = (blk << 3) + (h << 2);
)"
R"(                const int at = (blk << 1) + h;
)"
R"(
)"
R"(                const uint4 l01 = vload4(0, src0_ql + row0 + ((g0 >> 1)    ) * m);
)"
R"(                const uint4 l23 = vload4(0, src0_ql + row0 + ((g0 >> 1) + 1) * m);
)"
R"(                const uint4 hq  = vload4(0, src0_qh + row0 + (g0 >> 2) * m);
)"
R"(
)"
R"(                const ushort4 bl0 = (ushort4)((ushort)l01.s0, (ushort)l01.s1, (ushort)l01.s2, (ushort)l01.s3);
)"
R"(                const ushort4 bl1 = (ushort4)((ushort)(l01.s0 >> 16), (ushort)(l01.s1 >> 16), (ushort)(l01.s2 >> 16), (ushort)(l01.s3 >> 16));
)"
R"(                const ushort4 bl2 = (ushort4)((ushort)l23.s0, (ushort)l23.s1, (ushort)l23.s2, (ushort)l23.s3);
)"
R"(                const ushort4 bl3 = (ushort4)((ushort)(l23.s0 >> 16), (ushort)(l23.s1 >> 16), (ushort)(l23.s2 >> 16), (ushort)(l23.s3 >> 16));
)"
R"(                const uchar4  bh0 = (uchar4)((uchar)hq.s0, (uchar)hq.s1, (uchar)hq.s2, (uchar)hq.s3);
)"
R"(                const uchar4  bh1 = (uchar4)((uchar)(hq.s0 >> 8), (uchar)(hq.s1 >> 8), (uchar)(hq.s2 >> 8), (uchar)(hq.s3 >> 8));
)"
R"(                const uchar4  bh2 = (uchar4)((uchar)(hq.s0 >> 16), (uchar)(hq.s1 >> 16), (uchar)(hq.s2 >> 16), (uchar)(hq.s3 >> 16));
)"
R"(                const uchar4  bh3 = (uchar4)((uchar)(hq.s0 >> 24), (uchar)(hq.s1 >> 24), (uchar)(hq.s2 >> 24), (uchar)(hq.s3 >> 24));
)"
R"(
)"
R"(                COK_UNPACK(0) COK_UNPACK(1) COK_UNPACK(2) COK_UNPACK(3)
)"
R"(
)"
R"(                int8 d0 = (int8)(0), d1 = (int8)(0), d2 = (int8)(0), d3 = (int8)(0);
)"
R"(                COK_DOT_COL(0, at) COK_DOT_COL(1, at) COK_DOT_COL(2, at) COK_DOT_COL(3, at)
)"
R"(                const int at4 = at + (d0.s0 & fence);
)"
R"(                COK_DOT_COL(4, at4) COK_DOT_COL(5, at4) COK_DOT_COL(6, at4) COK_DOT_COL(7, at4)
)"
R"(
)"
R"(                const float8 sa = convert_float8(as_half8(read_imageui(src1_ds, 3 * blk + 1 + h)));
)"
R"(                // Apply the signed-code offset with the sum for this 16-value half.
)"
R"(                const float8 sm = sa * -32.0f;
)"
R"(                const float s0f = (float)(h ? as_char2(spk.s0).s1 : as_char2(spk.s0).s0) * (float)scd.s0;
)"
R"(                const float s1f = (float)(h ? as_char2(spk.s1).s1 : as_char2(spk.s1).s0) * (float)scd.s1;
)"
R"(                const float s2f = (float)(h ? as_char2(spk.s2).s1 : as_char2(spk.s2).s0) * (float)scd.s2;
)"
R"(                const float s3f = (float)(h ? as_char2(spk.s3).s1 : as_char2(spk.s3).s0) * (float)scd.s3;
)"
R"(                acc0 = mad(mad(da, convert_float8(d0), sm), s0f, acc0);
)"
R"(                acc1 = mad(mad(da, convert_float8(d1), sm), s1f, acc1);
)"
R"(                acc2 = mad(mad(da, convert_float8(d2), sm), s2f, acc2);
)"
R"(                acc3 = mad(mad(da, convert_float8(d3), sm), s3f, acc3);
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(
)"
R"(    local float8 reduceLM[COK_SG * (COOPK_NSG - 1)];
)"
R"(    float8 out0 = (float8)(0.0f), out1 = (float8)(0.0f);
)"
R"(    float8 out2 = (float8)(0.0f), out3 = (float8)(0.0f);
)"
R"(#define COK_REDUCE(accv, outv) \
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE); \
)"
R"(    if (sg > 0) { reduceLM[(sg - 1) * COK_SG + lane] = (accv); } \
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE); \
)"
R"(    if (sg == 0) { \
)"
R"(        float8 sum = (accv); \
)"
R"(        for (int s = 0; s < COOPK_NSG - 1; s++) { sum += reduceLM[s * COK_SG + lane]; } \
)"
R"(        (outv) = sum; \
)"
R"(    }
)"
R"(    COK_REDUCE(acc0, out0)
)"
R"(    COK_REDUCE(acc1, out1)
)"
R"(    COK_REDUCE(acc2, out2)
)"
R"(    COK_REDUCE(acc3, out3)
)"
R"(#undef COK_REDUCE
)"
R"(
)"
R"(#define COK_STORE_COL(c) \
)"
R"(    if ((c) < n_no_padding) { \
)"
R"(        vstore4((float4)(out0.s##c, out1.s##c, out2.s##c, out3.s##c), 0, dst + (c) * m + row0); \
)"
R"(    }
)"
R"(    if (sg == 0 && live) {
)"
R"(        dst += (size_t)ks * (size_t)m * (size_t)n_no_padding;
)"
R"(        COK_STORE_COL(0) COK_STORE_COL(1) COK_STORE_COL(2) COK_STORE_COL(3)
)"
R"(        COK_STORE_COL(4) COK_STORE_COL(5) COK_STORE_COL(6) COK_STORE_COL(7)
)"
R"(    }
)"
R"(#undef COK_STORE_COL
)"
R"(}
)"
