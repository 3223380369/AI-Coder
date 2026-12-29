R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_qcom_kernel_cooperative_matrix : enable
)"
R"(
)"
R"(// Q6_K x F32 GEMM with cl_qcom_kernel_cooperative_matrix: one 64x64 f16 C tile per wave,
)"
R"(// A dequantized in registers, B packed by kernel_pack_b_f16_coopmat.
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
R"(inline half8 dequant8(uint v, uint hh, half scale) {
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
R"(    t.s0 |= ((hh & 0x0003u) << 4) | ((hh & 0x000Cu) << 18);
)"
R"(    t.s1 |= ( hh & 0x0030u      ) | ((hh & 0x00C0u) << 14);
)"
R"(    t.s2 |= ((hh & 0x0300u) >> 4) | ((hh & 0x0C00u) << 10);
)"
R"(    t.s3 |= ((hh & 0x3000u) >> 8) | ((hh & 0xC000u) <<  6);
)"
R"(    t |= (uint4)(0x64006400);
)"
R"(
)"
R"(    return (as_half8(t) - (half8)(1056.0h)) * scale;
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
R"(#define MMA_K32(q0, q1, q2, q3, hA, hB, sc0, sc1, b) { \
)"
R"(        a_row_t ua0; \
)"
R"(        a_row_t ua1; \
)"
R"(        ua0.h = (half16)(dequant8(q0, (hA), sc0), dequant8(q1, (hA) >> 16, sc0)); \
)"
R"(        ua1.h = (half16)(dequant8(q2, (hB), sc1), dequant8(q3, (hB) >> 16, sc1)); \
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
R"(kernel void kernel_gemm_noshuffle_q6_k_f32_coopmat(
)"
R"(        global const uint * src0_ql,  // A: q6_K low nibbles,     [K/8][M] u32
)"
R"(        global const uint * src0_qh,  // A: q6_K high 2-bit,      [K/16][M] u32
)"
R"(        global const uint * src0_s,   // A: int8 sub-scales,      [M][K/16] (4 per u32)
)"
R"(        global const half * src0_d,   // A: per-superblock scale, [K/256][M] f16
)"
R"(        global const half * src1,     // B: packed f16 tiles
)"
R"(        global       char * dst,      // C: [N][M] f32
)"
R"(        ulong               offsetd,
)"
R"(        int                 K,
)"
R"(        int                 M,
)"
R"(        int                 N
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
R"(    global const uint * qp  = src0_ql + lrow;
)"
R"(    global const uint * qhp = src0_qh + lrow;
)"
R"(    global const half * bp  = src1 + (ulong)tn * (K / 16) * 1024;
)"
R"(    global const uint * sp  = src0_s + (ulong)lrow * (K / 64);
)"
R"(
)"
R"(    mat_c_t acc = qcom_coop_mat_init(0.0);
)"
R"(
)"
R"(#pragma unroll 1
)"
R"(    for (int k0 = 0; k0 < K; k0 += 64) {
)"
R"(        const half dd = src0_d[(ulong)(k0 >> 8) * M + lrow];
)"
R"(
)"
R"(        const half4 g = convert_half4(as_char4(sp[0])) * dd;
)"
R"(        sp += 1;
)"
R"(
)"
R"(        uint8 qv;
)"
R"(        qv.s0 = qp[0];
)"
R"(        qv.s1 = qp[M];
)"
R"(        qv.s2 = qp[2 * M];
)"
R"(        qv.s3 = qp[3 * M];
)"
R"(        qv.s4 = qp[4 * M];
)"
R"(        qv.s5 = qp[5 * M];
)"
R"(        qv.s6 = qp[6 * M];
)"
R"(        qv.s7 = qp[7 * M];
)"
R"(        qp += 8 * M;
)"
R"(
)"
R"(        uint4 hv;
)"
R"(        hv.s0 = qhp[0];
)"
R"(        hv.s1 = qhp[M];
)"
R"(        hv.s2 = qhp[2 * M];
)"
R"(        hv.s3 = qhp[3 * M];
)"
R"(        qhp += 4 * M;
)"
R"(
)"
R"(        MMA_K32(qv.s0, qv.s1, qv.s2, qv.s3, hv.s0, hv.s1, g.s0, g.s1, bp)
)"
R"(        MMA_K32(qv.s4, qv.s5, qv.s6, qv.s7, hv.s2, hv.s3, g.s2, g.s3, bp + 2048)
)"
R"(        bp += 4096;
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
