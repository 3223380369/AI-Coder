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
R"(    (((uint)(a) & 0xFFu) | (((uint)(b) & 0xFFu) << 8) | (((uint)(c) & 0xFFu) << 16) | (((uint)(e) & 0xFFu) << 24))
)"
R"(
)"
R"(// Pack each four K values as (0, 2, 1, 3); scales and sums are interleaved at width eight.
)"
R"(kernel void kernel_quant_a_q8_1_k4(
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
R"(        ds[(2 * b) * 8 + col] = (half)0;
)"
R"(        ds[(2 * b + 1) * 8 + col] = (half)0;
)"
R"(        return;
)"
R"(    }
)"
R"(    src = (global const float *)((global const char *)src + offset_src);
)"
R"(    const int base = blk * 32;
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
R"(    const float d = amax / 127.0f;
)"
R"(    const float id = amax > 0.0f ? 127.0f / amax : 0.0f;
)"
R"(    int q[32];
)"
R"(    int sum = 0;
)"
R"(    #pragma unroll
)"
R"(    for (int i = 0; i < 32; ++i) {
)"
R"(        q[i] = (int)rint(v[i] * id);
)"
R"(        sum += q[i];
)"
R"(    }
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
R"(    ds[(2 * b) * 8 + col] = (half)d;
)"
R"(    ds[(2 * b + 1) * 8 + col] = (half)(d * (float)sum);
)"
R"(}
)"
R"(
)"
R"(#define COK_SPREAD(t) (((t) | ((t) << 12)) & 0x0F0F0F0Fu)
)"
R"(#define COK_DOT_RC4(r, c) \
)"
R"(    d##r.s##c = dot_acc_sat_4x8packed_ss_int(W0.s##r, A.s0, d##r.s##c); \
)"
R"(    d##r.s##c = dot_acc_sat_4x8packed_ss_int(W1.s##r, A.s1, d##r.s##c); \
)"
R"(    d##r.s##c = dot_acc_sat_4x8packed_ss_int(W2.s##r, A.s2, d##r.s##c); \
)"
R"(    d##r.s##c = dot_acc_sat_4x8packed_ss_int(W3.s##r, A.s3, d##r.s##c);
)"
R"(#define COK_DOT_COL4(c, t) \
)"
R"(    { const uint4 A = read_imageui(src1_qa, (c) * k_t + (t)); \
)"
R"(      COK_DOT_RC4(0, c) COK_DOT_RC4(1, c) COK_DOT_RC4(2, c) COK_DOT_RC4(3, c) }
)"
R"(
)"
R"(kernel void kernel_gemm_coopk_q4_k_q8_1_dp4a_bin_c8(
)"
R"(    global const uint  * src0_q,
)"
R"(    global const uchar * src0_s,
)"
R"(    global const half  * src0_d,
)"
R"(    global const half  * src0_dm,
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
R"(    uchar mask_d6,
)"
R"(    uchar mask_d4,
)"
R"(    uchar mask_hi2,
)"
R"(    int ksplit
)"
R"() {
)"
R"(    dst = (global float *)((global char *)dst + offsetd);
)"
R"(    const int gx = get_global_id(0);
)"
R"(    const int sg = get_local_id(1);
)"
R"(    const int lane = get_local_id(0);
)"
R"(    const int ks = get_group_id(1);
)"
R"(    const int row0 = gx * COK_ROWS;
)"
R"(    const int num_32blk = k / 32;
)"
R"(    const int k_t = k >> 4;
)"
R"(    const int fence = (int)(mask_d6 >> 6);
)"
R"(    const int nslice = ksplit * COOPK_NSG;
)"
R"(    const int chunk = (num_32blk + nslice - 1) / nslice;
)"
R"(    const int b_beg = (ks * COOPK_NSG + sg) * chunk;
)"
R"(    const int b_end = min(b_beg + chunk, num_32blk);
)"
R"(    float8 acc0 = (float8)(0.0f), acc1 = (float8)(0.0f);
)"
R"(    float8 acc2 = (float8)(0.0f), acc3 = (float8)(0.0f);
)"
R"(
)"
R"(    for (int sb = b_beg >> 3; sb * 8 < b_end; ++sb) {
)"
R"(        const half4 dd = vload4(0, src0_d + row0 + sb * m);
)"
R"(        const half4 dmm = vload4(0, src0_dm + row0 + sb * m);
)"
R"(        global const uchar * sc = src0_s + sb * 12 * m + row0;
)"
R"(        const int j_beg = max(b_beg - sb * 8, 0);
)"
R"(        const int j_end = min(b_end - sb * 8, 8);
)"
R"(        for (int j = j_beg; j < j_end; ++j) {
)"
R"(            const int blk = sb * 8 + j;
)"
R"(            int8 d0 = (int8)(0), d1 = (int8)(0), d2 = (int8)(0), d3 = (int8)(0);
)"
R"(            for (int h = 0; h < 2; ++h) {
)"
R"(                const int u0 = (blk << 2) + (h << 1);
)"
R"(                const int at = (blk << 1) + h;
)"
R"(                const uint4 wa = vload4(0, src0_q + row0 + u0 * m);
)"
R"(                const uint4 wb = vload4(0, src0_q + row0 + (u0 + 1) * m);
)"
R"(                const uint4 W0 = COK_SPREAD(wa & 0xFFFFu);
)"
R"(                const uint4 W1 = COK_SPREAD(wa >> 16);
)"
R"(                const uint4 W2 = COK_SPREAD(wb & 0xFFFFu);
)"
R"(                const uint4 W3 = COK_SPREAD(wb >> 16);
)"
R"(                COK_DOT_COL4(0, at) COK_DOT_COL4(1, at) COK_DOT_COL4(2, at) COK_DOT_COL4(3, at)
)"
R"(                // Keep the second activation group dependent on the first dot products.
)"
R"(                const int at4 = at + (d0.s0 & fence);
)"
R"(                COK_DOT_COL4(4, at4) COK_DOT_COL4(5, at4) COK_DOT_COL4(6, at4) COK_DOT_COL4(7, at4)
)"
R"(            }
)"
R"(            uchar4 scv, mnv;
)"
R"(            if (j < 4) {
)"
R"(                scv = vload4(0, sc + j * m) & (uchar4)(mask_d6);
)"
R"(                mnv = vload4(0, sc + (j + 4) * m) & (uchar4)(mask_d6);
)"
R"(            } else {
)"
R"(                const uchar4 bh = vload4(0, sc + (j + 4) * m);
)"
R"(                const uchar4 bl = vload4(0, sc + (j - 4) * m);
)"
R"(                const uchar4 bj = vload4(0, sc + j * m);
)"
R"(                scv = (bh & (uchar4)(mask_d4)) | ((bl >> (uchar4)(6)) << (uchar4)(4));
)"
R"(                mnv = (bh >> (uchar4)(4)) | ((bj >> (uchar4)(6)) << (uchar4)(4));
)"
R"(            }
)"
R"(            const float4 scf = convert_float4(dd) * convert_float4(scv);
)"
R"(            const float4 mnf = convert_float4(dmm) * convert_float4(mnv);
)"
R"(            const float8 da = convert_float8(as_half8(read_imageui(src1_ds, 2 * blk)));
)"
R"(            acc0 = mad(convert_float8(d0), da * scf.s0, acc0);
)"
R"(            acc1 = mad(convert_float8(d1), da * scf.s1, acc1);
)"
R"(            acc2 = mad(convert_float8(d2), da * scf.s2, acc2);
)"
R"(            acc3 = mad(convert_float8(d3), da * scf.s3, acc3);
)"
R"(            const float8 sa = convert_float8(as_half8(read_imageui(src1_ds, 2 * blk + 1)));
)"
R"(            acc0 = mad(sa, -mnf.s0, acc0);
)"
R"(            acc1 = mad(sa, -mnf.s1, acc1);
)"
R"(            acc2 = mad(sa, -mnf.s2, acc2);
)"
R"(            acc3 = mad(sa, -mnf.s3, acc3);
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
R"(#define COK_STORE_COL(c) \
)"
R"(    if ((c) < n_no_padding) { \
)"
R"(        vstore4((float4)(out0.s##c, out1.s##c, out2.s##c, out3.s##c), 0, dst + (c) * m + row0); \
)"
R"(    }
)"
R"(    if (sg == 0) {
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
