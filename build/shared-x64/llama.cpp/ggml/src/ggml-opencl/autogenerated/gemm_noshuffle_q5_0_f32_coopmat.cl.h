R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_qcom_kernel_cooperative_matrix : enable
)"
R"(
)"
R"(// Q5_0 x F32 GEMM with cl_qcom_kernel_cooperative_matrix: one 64x64 f16 C tile per wave,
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
R"(inline half8 dequant8(uint v, uint h, half d) {
)"
R"(    uint4 t;
)"
R"(    t.s0 = ( v        & 0x000F) | ((v << 12) & 0x000F0000) | ((h << 4) & 0x0010) | ((h << 19) & 0x00100000);
)"
R"(    t.s1 = ((v >>  8) & 0x000F) | ((v <<  4) & 0x000F0000) | ((h << 2) & 0x0010) | ((h << 17) & 0x00100000);
)"
R"(    t.s2 = ((v >> 16) & 0x000F) | ((v >>  4) & 0x000F0000) | ( h       & 0x0010) | ((h << 15) & 0x00100000);
)"
R"(    t.s3 = ((v >> 24) & 0x000F) | ((v >> 12) & 0x000F0000) | ((h >> 2) & 0x0010) | ((h << 13) & 0x00100000);
)"
R"(    t |= (uint4)(0x64006400);
)"
R"(
)"
R"(    return (as_half8(t) - (half8)(1040.0h)) * d;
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
R"(#define LOAD_Q(qv, hv, dd, o) { \
)"
R"(        qv.s0 = (uint)qp[(8 * (o) + 0) * M] | ((uint)qp[(8 * (o) + 1) * M] << 16); \
)"
R"(        qv.s1 = (uint)qp[(8 * (o) + 2) * M] | ((uint)qp[(8 * (o) + 3) * M] << 16); \
)"
R"(        qv.s2 = (uint)qp[(8 * (o) + 4) * M] | ((uint)qp[(8 * (o) + 5) * M] << 16); \
)"
R"(        qv.s3 = (uint)qp[(8 * (o) + 6) * M] | ((uint)qp[(8 * (o) + 7) * M] << 16); \
)"
R"(        hv.s0 = hp[(4 * (o) + 0) * M]; \
)"
R"(        hv.s1 = hp[(4 * (o) + 1) * M]; \
)"
R"(        hv.s2 = hp[(4 * (o) + 2) * M]; \
)"
R"(        hv.s3 = hp[(4 * (o) + 3) * M]; \
)"
R"(        dd    = dp[(o) * M]; }
)"
R"(
)"
R"(#define MMA_K32(qv, hv, dd, b) { \
)"
R"(        a_row_t ua0; \
)"
R"(        a_row_t ua1; \
)"
R"(        ua0.h = (half16)(dequant8(qv.s0, hv.s0, dd), dequant8(qv.s1, hv.s1, dd)); \
)"
R"(        ua1.h = (half16)(dequant8(qv.s2, hv.s2, dd), dequant8(qv.s3, hv.s3, dd)); \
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
R"(kernel void kernel_gemm_noshuffle_q5_0_f32_coopmat(
)"
R"(        global const ushort * src0_q,  // A: q5_0 quants, [K/4][M] u16
)"
R"(        global const uchar  * src0_qh, // A: q5_0 high bits, [K/8][M] u8
)"
R"(        global const half   * src0_d,  // A: q5_0 scales, [K/32][M] f16
)"
R"(        global const half   * src1,    // B: packed f16 tiles
)"
R"(        global       char   * dst,     // C: [N][M] f32
)"
R"(        ulong                 offsetd,
)"
R"(        int                   K,
)"
R"(        int                   M,
)"
R"(        int                   N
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
R"(    global const ushort * qp = src0_q  + row + lane;
)"
R"(    global const uchar  * hp = src0_qh + row + lane;
)"
R"(    global const half   * dp = src0_d  + row + lane;
)"
R"(    global const half   * bp = src1 + (ulong)tn * (K / 16) * 1024;
)"
R"(
)"
R"(    mat_c_t acc = qcom_coop_mat_init(0.0);
)"
R"(
)"
R"(    {
)"
R"(        const int odd = (K / 32) & 1;
)"
R"(        const int ob  = odd ? 0 : 1;
)"
R"(        uint4 qa;
)"
R"(        uint4 qb;
)"
R"(        uint4 ha;
)"
R"(        uint4 hb;
)"
R"(        half  da;
)"
R"(        half  db;
)"
R"(        LOAD_Q(qa, ha, da, 0)
)"
R"(        LOAD_Q(qb, hb, db, ob)
)"
R"(        da = odd ? 0.0h : da;
)"
R"(        MMA_K32(qa, ha, da, bp)
)"
R"(        MMA_K32(qb, hb, db, bp + ob * 2048)
)"
R"(        qp += (ob + 1) * 8 * M;
)"
R"(        hp += (ob + 1) * 4 * M;
)"
R"(        dp += (ob + 1) * M;
)"
R"(        bp += (ob + 1) * 2048;
)"
R"(    }
)"
R"(
)"
R"(#pragma unroll 1
)"
R"(    for (int k0 = (K / 32) & 1 ? 32 : 64; k0 < K; k0 += 64) {
)"
R"(        uint4 qa;
)"
R"(        uint4 qb;
)"
R"(        uint4 ha;
)"
R"(        uint4 hb;
)"
R"(        half  da;
)"
R"(        half  db;
)"
R"(        LOAD_Q(qa, ha, da, 0)
)"
R"(        LOAD_Q(qb, hb, db, 1)
)"
R"(        MMA_K32(qa, ha, da, bp)
)"
R"(        MMA_K32(qb, hb, db, bp + 2048)
)"
R"(        qp += 16 * M;
)"
R"(        hp +=  8 * M;
)"
R"(        dp +=  2 * M;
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
