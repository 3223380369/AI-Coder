R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_qcom_kernel_cooperative_matrix : enable
)"
R"(
)"
R"(// Q5_K x F32 GEMM with cl_qcom_kernel_cooperative_matrix: one 64x64 f16 C tile per wave,
)"
R"(// A dequantized in registers, B packed by kernel_pack_b_f16_coopmat.
)"
R"(
)"
R"(#define K_SCALE_SIZE 12
)"
R"(
)"
R"(typedef half mat_a_t __attribute__((qcom_coop_mat(CLK_COOPERATIVE_MATRIX_SCOPE_SUBGROUP_QCOM, 64, 16, CLK_COOPERATIVE_MATRIX_A_QCOM)));
)"
R"(typedef half mat_b_t __attribute__((qcom_coop_mat(CLK_COOPERATIVE_MATRIX_SCOPE_SUBGROUP_QCOM, 16, 64, CLK_COOPERATIVE_MATRIX_B_QCOM)));
)"
R"(typedef half mat_c_t __attribute__((qcom_coop_mat(CLK_COOPERATIVE_MATRIX_SCOPE_SUBGROUP_QCOM, 64, 64, CLK_COOPERATIVE_MATRIX_ACCUMULATOR_QCOM)));
)"
R"(
)"
R"(typedef half half1024 __attribute__((ext_vector_type(1024)));
)"
R"(typedef half half4096 __attribute__((ext_vector_type(4096)));
)"
R"(
)"
R"(typedef union {
)"
R"(    half1024 v;
)"
R"(    half16   h;
)"
R"(} a_row_t;
)"
R"(
)"
R"(typedef union {
)"
R"(    half4096 v;
)"
R"(    struct {
)"
R"(        half16 h0;
)"
R"(        half16 h1;
)"
R"(        half16 h2;
)"
R"(        half16 h3;
)"
R"(    } s;
)"
R"(} c_row_t;
)"
R"(
)"
R"(inline half8 dequant8(uint v, uint h, half scale, half nminv) {
)"
R"(    uint4 t;
)"
R"(    t.s0 = ( v        & 0x000F) | ((v << 12) & 0x000F0000);
)"
R"(    t.s1 = ((v >>  8) & 0x000F) | ((v <<  4) & 0x000F0000);
)"
R"(    t.s2 = ((v >> 16) & 0x000F) | ((v >>  4) & 0x000F0000);
)"
R"(    t.s3 = ((v >> 24) & 0x000F) | ((v >> 12) & 0x000F0000);
)"
R"(    t.s0 |= ((h & 0x01u) << 4) | ((h & 0x02u) << 19);
)"
R"(    t.s1 |= ((h & 0x04u) << 2) | ((h & 0x08u) << 17);
)"
R"(    t.s2 |= ( h & 0x10u      ) | ((h & 0x20u) << 15);
)"
R"(    t.s3 |= ((h & 0x40u) >> 2) | ((h & 0x80u) << 13);
)"
R"(    t |= (uint4)(0x64006400);
)"
R"(
)"
R"(    return (as_half8(t) - (half8)(1024.0h)) * scale + nminv;
)"
R"(}
)"
R"(
)"
R"(inline void store_c16(global float * p, half16 h, int j0, int nv, int M) {
)"
R"(    float16 f = convert_float16(h);
)"
R"(    if (j0 +  0 < nv) p[(ulong)(j0 +  0) * M] = f.s0;
)"
R"(    if (j0 +  1 < nv) p[(ulong)(j0 +  1) * M] = f.s1;
)"
R"(    if (j0 +  2 < nv) p[(ulong)(j0 +  2) * M] = f.s2;
)"
R"(    if (j0 +  3 < nv) p[(ulong)(j0 +  3) * M] = f.s3;
)"
R"(    if (j0 +  4 < nv) p[(ulong)(j0 +  4) * M] = f.s4;
)"
R"(    if (j0 +  5 < nv) p[(ulong)(j0 +  5) * M] = f.s5;
)"
R"(    if (j0 +  6 < nv) p[(ulong)(j0 +  6) * M] = f.s6;
)"
R"(    if (j0 +  7 < nv) p[(ulong)(j0 +  7) * M] = f.s7;
)"
R"(    if (j0 +  8 < nv) p[(ulong)(j0 +  8) * M] = f.s8;
)"
R"(    if (j0 +  9 < nv) p[(ulong)(j0 +  9) * M] = f.s9;
)"
R"(    if (j0 + 10 < nv) p[(ulong)(j0 + 10) * M] = f.sa;
)"
R"(    if (j0 + 11 < nv) p[(ulong)(j0 + 11) * M] = f.sb;
)"
R"(    if (j0 + 12 < nv) p[(ulong)(j0 + 12) * M] = f.sc;
)"
R"(    if (j0 + 13 < nv) p[(ulong)(j0 + 13) * M] = f.sd;
)"
R"(    if (j0 + 14 < nv) p[(ulong)(j0 + 14) * M] = f.se;
)"
R"(    if (j0 + 15 < nv) p[(ulong)(j0 + 15) * M] = f.sf;
)"
R"(}
)"
R"(
)"
R"(#define MMA_K32(q0, q1, q2, q3, h0_, h1_, h2_, h3_, sc, nm, b) { \
)"
R"(        a_row_t ua0; \
)"
R"(        a_row_t ua1; \
)"
R"(        ua0.h = (half16)(dequant8(q0, h0_, sc, nm), dequant8(q1, h1_, sc, nm)); \
)"
R"(        ua1.h = (half16)(dequant8(q2, h2_, sc, nm), dequant8(q3, h3_, sc, nm)); \
)"
R"(        mat_a_t a0 = __builtin_astype(ua0.v, mat_a_t); \
)"
R"(        mat_a_t a1 = __builtin_astype(ua1.v, mat_a_t); \
)"
R"(        mat_b_t b0 = qcom_coop_mat_load((b),        CLK_COOPERATIVE_MATRIX_LAYOUT_COLUMN_MAJOR_QCOM, 16); \
)"
R"(        mat_b_t b1 = qcom_coop_mat_load((b) + 1024, CLK_COOPERATIVE_MATRIX_LAYOUT_COLUMN_MAJOR_QCOM, 16); \
)"
R"(        acc = qcom_coop_mat_mulAdd(a0, b0, acc, CLK_COOPERATIVE_MATRIX_OPERAND_NONE_QCOM); \
)"
R"(        acc = qcom_coop_mat_mulAdd(a1, b1, acc, CLK_COOPERATIVE_MATRIX_OPERAND_NONE_QCOM); }
)"
R"(
)"
R"(#define STEP64(sa, na, sb_, nb_) { \
)"
R"(        uint8 qv; \
)"
R"(        qv.s0 = qp[0]; \
)"
R"(        qv.s1 = qp[M]; \
)"
R"(        qv.s2 = qp[2 * M]; \
)"
R"(        qv.s3 = qp[3 * M]; \
)"
R"(        qv.s4 = qp[4 * M]; \
)"
R"(        qv.s5 = qp[5 * M]; \
)"
R"(        qv.s6 = qp[6 * M]; \
)"
R"(        qv.s7 = qp[7 * M]; \
)"
R"(        qp += 8 * M; \
)"
R"(        uint8 hv; \
)"
R"(        hv.s0 = qhp[0]; \
)"
R"(        hv.s1 = qhp[M]; \
)"
R"(        hv.s2 = qhp[2 * M]; \
)"
R"(        hv.s3 = qhp[3 * M]; \
)"
R"(        hv.s4 = qhp[4 * M]; \
)"
R"(        hv.s5 = qhp[5 * M]; \
)"
R"(        hv.s6 = qhp[6 * M]; \
)"
R"(        hv.s7 = qhp[7 * M]; \
)"
R"(        qhp += 8 * M; \
)"
R"(        MMA_K32(qv.s0, qv.s1, qv.s2, qv.s3, hv.s0, hv.s1, hv.s2, hv.s3, sa, na, bp) \
)"
R"(        MMA_K32(qv.s4, qv.s5, qv.s6, qv.s7, hv.s4, hv.s5, hv.s6, hv.s7, sb_, nb_, bp + 2048) \
)"
R"(        bp += 4096; }
)"
R"(
)"
R"(kernel void kernel_gemm_noshuffle_q5_k_f32_coopmat(
)"
R"(        global const uint  * src0_q,   // A: q5_K low nibbles,      [K/8][M] u32
)"
R"(        global const uchar * src0_qh,  // A: q5_K high bits,        [K/8][M] u8
)"
R"(        global const uchar * src0_s,   // A: 6-bit scale/min codes, [K/256*12][M] u8
)"
R"(        global const half  * src0_d,   // A: per-superblock scale,  [K/256][M] f16
)"
R"(        global const half  * src0_dm,  // A: per-superblock min,    [K/256][M] f16
)"
R"(        global const half  * src1,     // B: packed f16 tiles
)"
R"(        global       char  * dst,      // C: [N][M] f32
)"
R"(        ulong                offsetd,
)"
R"(        int                  K,
)"
R"(        int                  M,
)"
R"(        int                  N
)"
R"() {
)"
R"(    const int lane    = get_local_id(0);
)"
R"(    const int row     = get_global_id(1) * 64;
)"
R"(    const int tn      = get_global_id(2);
)"
R"(    const int n_tiles = (N + 63) / 64;
)"
R"(
)"
R"(    if (tn >= n_tiles) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const int lrow = row + lane;
)"
R"(
)"
R"(    global const uint  * qp  = src0_q  + lrow;
)"
R"(    global const uchar * qhp = src0_qh + lrow;
)"
R"(    global const half  * bp  = src1 + (ulong)tn * (K / 16) * 1024;
)"
R"(
)"
R"(    mat_c_t acc = qcom_coop_mat_init(0.0);
)"
R"(
)"
R"(#pragma unroll 1
)"
R"(    for (int k0 = 0; k0 < K; k0 += 128) {
)"
R"(        const int  sb  = k0 >> 8;
)"
R"(        const half dd  = src0_d [(ulong)sb * M + lrow];
)"
R"(        const half dmm = src0_dm[(ulong)sb * M + lrow];
)"
R"(
)"
R"(        global const uchar * sp = src0_s + (ulong)(sb * K_SCALE_SIZE) * M + lrow;
)"
R"(        const uchar4 c0 = (uchar4)(sp[0],     sp[M],     sp[2 * M],  sp[3 * M]);
)"
R"(        const uchar4 c1 = (uchar4)(sp[4 * M], sp[5 * M], sp[6 * M],  sp[7 * M]);
)"
R"(        const uchar4 c2 = (uchar4)(sp[8 * M], sp[9 * M], sp[10 * M], sp[11 * M]);
)"
R"(        const uchar4 sl = c0 & (uchar)0x3F;
)"
R"(        const uchar4 ml = c1 & (uchar)0x3F;
)"
R"(        const uchar4 sh = (c2 & (uchar)0x0F) | ((c0 >> (uchar)2) & (uchar)0x30);
)"
R"(        const uchar4 mh = (c2 >> (uchar)4)   | ((c1 >> (uchar)2) & (uchar)0x30);
)"
R"(        const int    hi = (k0 >> 7) & 1;
)"
R"(        const half4  S  = dd * convert_half4(hi ? sh : sl);
)"
R"(        const half4  Nm = -(dmm * convert_half4(hi ? mh : ml));
)"
R"(
)"
R"(        STEP64(S.s0, Nm.s0, S.s1, Nm.s1)
)"
R"(        STEP64(S.s2, Nm.s2, S.s3, Nm.s3)
)"
R"(    }
)"
R"(
)"
R"(    c_row_t uc;
)"
R"(    uc.v = __builtin_astype(acc, half4096);
)"
R"(
)"
R"(    global float * p = (global float *)(dst + offsetd) + (ulong)tn * 64 * M + row + lane;
)"
R"(    const int nv = N - tn * 64;
)"
R"(    store_c16(p, uc.s.h0,  0, nv, M);
)"
R"(    store_c16(p, uc.s.h1, 16, nv, M);
)"
R"(    store_c16(p, uc.s.h2, 32, nv, M);
)"
R"(    store_c16(p, uc.s.h3, 48, nv, M);
)"
R"(}
)"
