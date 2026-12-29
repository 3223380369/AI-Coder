R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(#pragma OPENCL EXTENSION cl_qcom_kernel_cooperative_matrix : enable
)"
R"(
)"
R"(// MoE q6_k x f32 GEMM with cl_qcom_kernel_cooperative_matrix: m64n32k16, f16 in, f32 accumulate.
)"
R"(// One wave computes 64 weight rows x one tile of 32 token slots, like kernel_gemm_moe_q6_k_f32_ns.
)"
R"(// A is the transposed q6_k weight (same layout as the ns kernel), dequantized in registers.
)"
R"(// B is the f16 copy of the reordered activations written by kernel_moe_reorder_b_f16 (moe_reorder_b.cl).
)"
R"(// A is dequantized in registers, staged through local memory (one row per lane) and loaded with qcom_coop_mat_load;
)"
R"(// C is stored with qcom_coop_mat_store to local memory and read back one row per lane. B is loaded from global memory.
)"
R"(// Keep this kernel alone in the program: with another kernel before it, the compiler gave wrong results.
)"
R"(
)"
R"(typedef half  mat_a_t __attribute__((qcom_coop_mat(CLK_COOPERATIVE_MATRIX_SCOPE_SUBGROUP_QCOM, 64, 16, CLK_COOPERATIVE_MATRIX_A_QCOM)));
)"
R"(typedef half  mat_b_t __attribute__((qcom_coop_mat(CLK_COOPERATIVE_MATRIX_SCOPE_SUBGROUP_QCOM, 16, 32, CLK_COOPERATIVE_MATRIX_B_QCOM)));
)"
R"(typedef float mat_c_t __attribute__((qcom_coop_mat(CLK_COOPERATIVE_MATRIX_SCOPE_SUBGROUP_QCOM, 64, 32, CLK_COOPERATIVE_MATRIX_ACCUMULATOR_QCOM)));
)"
R"(
)"
R"(// 8 q6 values (low nibbles in v, 2 high bits each in the low 16 bits of h) -> (q - 32) * scale in k order 0 4 1 5 2 6 3 7.
)"
R"(// Computed in f32 and rounded once to f16.
)"
R"(inline half8 q6_k_to_f16x8(uint v, uint h, float scale) {
)"
R"(    uint4 t;
)"
R"(    t.s0 = ( v        & 0x000F000F) | ((h << 4) & 0x30) | ((h << 12) & 0x00300000);
)"
R"(    t.s1 = ((v >>  4) & 0x000F000F) | ((h << 2) & 0x30) | ((h << 10) & 0x00300000);
)"
R"(    t.s2 = ((v >>  8) & 0x000F000F) | ( h       & 0x30) | ((h <<  8) & 0x00300000);
)"
R"(    t.s3 = ((v >> 12) & 0x000F000F) | ((h >> 2) & 0x30) | ((h <<  6) & 0x00300000);
)"
R"(    t |= (uint4)(0x64006400);
)"
R"(    return convert_half8((convert_float8(as_half8(t)) - 1056.0f) * scale);
)"
R"(}
)"
R"(
)"
R"(// loads of one K step of 32 for row rl into the *n variables
)"
R"(#define LOAD_A(kk) { \
)"
R"(        const uint sub = (kk) / 32; \
)"
R"(        const uint sb  = sub / 8; \
)"
R"(        const uint jj  = sub % 8; \
)"
R"(        const uint nsb = ne00 / 256; \
)"
R"(        const uint dof = rl + sb * ne01 + expert * nsb * ne01; \
)"
R"(        const uint qo = expert * (ne00 / 8) * ne01 + rl + ((kk) / 8) * ne01; \
)"
R"(        qn.s0 = read_imageui(src0_ql, (int)(qo           )).x; \
)"
R"(        qn.s1 = read_imageui(src0_ql, (int)(qo +     ne01)).x; \
)"
R"(        qn.s2 = read_imageui(src0_ql, (int)(qo + 2 * ne01)).x; \
)"
R"(        qn.s3 = read_imageui(src0_ql, (int)(qo + 3 * ne01)).x; \
)"
R"(        const float dv = (float)src0_d[dof]; \
)"
R"(        global const char * scp = src0_s + (expert * ne01 + rl) * (nsb * 16) + sb * 16; \
)"
R"(        s0n = dv * (float)scp[jj * 2]; \
)"
R"(        s1n = dv * (float)scp[jj * 2 + 1]; \
)"
R"(        const uint qhb = rl + (sub * 2) * ne01 + expert * (nsb * 16) * ne01; \
)"
R"(        h0n = src0_qh[qhb]; \
)"
R"(        h1n = src0_qh[qhb + ne01]; }
)"
R"(
)"
R"(#define STORE_C(v, idx) { \
)"
R"(        if ((idx) != 0xFFFFFFFFu && wr) { \
)"
R"(            write_imagef(dst, (int)((idx) * ne01 + row + lane), (v)); \
)"
R"(        } }
)"
R"(
)"
R"(#define STORE_C16(u, ix) \
)"
R"(    STORE_C(u.s0, ix.s0) STORE_C(u.s1, ix.s1) STORE_C(u.s2, ix.s2) STORE_C(u.s3, ix.s3) \
)"
R"(    STORE_C(u.s4, ix.s4) STORE_C(u.s5, ix.s5) STORE_C(u.s6, ix.s6) STORE_C(u.s7, ix.s7) \
)"
R"(    STORE_C(u.s8, ix.s8) STORE_C(u.s9, ix.s9) STORE_C(u.sa, ix.sa) STORE_C(u.sb, ix.sb) \
)"
R"(    STORE_C(u.sc, ix.sc) STORE_C(u.sd, ix.sd) STORE_C(u.se, ix.se) STORE_C(u.sf, ix.sf)
)"
R"(
)"
R"(// Same arguments as kernel_gemm_moe_q6_k_f32_ns, except src1 is the f16 buffer of kernel_moe_reorder_b_f16.
)"
R"(// global size (64, ne01/64 rounded up, max tiles), local size (64, 1, 1)
)"
R"(__attribute__((reqd_work_group_size(64, 1, 1)))
)"
R"(kernel void kernel_gemm_moe_q6_k_f32_ns_coopmat(
)"
R"(        __read_only  image1d_buffer_t src0_ql,   // A: [E][K/8][M] u32, 8 low nibbles in natural k order
)"
R"(        __global     const uint *     src0_qh,   // A: [E][K/16][M] u32, 2 high bits of each of the 16 k
)"
R"(        __global     const char *     src0_s,    // A: [E][M][K/256][16] int8 scales, one per 16 k
)"
R"(        __global     const half *     src0_d,    // A: [E][K/256][M] f16
)"
R"(        __global     const half *     src1,      // B: [slot][K] f16
)"
R"(        __global     uint *           src2,      // token slot -> dst row, 0xFFFFFFFF for padding
)"
R"(        __global     ushort *         src2_emap, // tile -> expert
)"
R"(        __write_only image1d_buffer_t dst,
)"
R"(        __global     int *            total_tiles,
)"
R"(        uint ne00,
)"
R"(        uint ne01,
)"
R"(        uint is_ragged,
)"
R"(        uint skip_gran
)"
R"() {
)"
R"(    const uint lane = get_local_id(0);
)"
R"(    const uint row  = get_global_id(1) * 64;
)"
R"(    const uint tile = get_global_id(2);
)"
R"(
)"
R"(    if (tile >= (uint)total_tiles[0]) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const uint expert = src2_emap[tile];
)"
R"(    const uint col    = tile * 32;
)"
R"(    // rows past ne01 (ne01 % 64 == 32) load the last row and are not stored
)"
R"(    const uint rl     = min(row + lane, ne01 - 1);
)"
R"(
)"
R"(    // dst rows of the tile, read back as vectors at the store (uniform global loads there are slow)
)"
R"(    local uint out_idx[32];
)"
R"(    if (lane < 32) {
)"
R"(        out_idx[lane] = src2[col + lane];
)"
R"(    }
)"
R"(
)"
R"(    global const half * bp = src1 + (ulong)col * ne00;
)"
R"(
)"
R"(    local half  la[2][64 * 16];  // A tiles, row-major, ld 16
)"
R"(    local float lc[64 * 32];     // C tile, row-major, ld 32
)"
R"(
)"
R"(    mat_c_t acc = qcom_coop_mat_init(0.0f);
)"
R"(
)"
R"(    // the loads of the next K step are issued before the dequant and MMA of the current one
)"
R"(    uint4 qn; float s0n; float s1n; uint h0n; uint h1n;
)"
R"(    LOAD_A(0)
)"
R"(
)"
R"(#pragma unroll 1
)"
R"(    for (uint k0 = 0; k0 < ne00; k0 += 32) {
)"
R"(        const uint4 q = qn; const float sc0 = s0n; const float sc1 = s1n; const uint hq0 = h0n; const uint hq1 = h1n;
)"
R"(        if (k0 + 32 < ne00) {
)"
R"(            LOAD_A(k0 + 32)
)"
R"(        }
)"
R"(
)"
R"(        half16 h0 = (half16)(q6_k_to_f16x8(q.s0, hq0, sc0), q6_k_to_f16x8(q.s1, hq0 >> 16, sc0));
)"
R"(        half16 h1 = (half16)(q6_k_to_f16x8(q.s2, hq1, sc1), q6_k_to_f16x8(q.s3, hq1 >> 16, sc1));
)"
R"(        vstore16(h0, 0, la[0] + lane * 16);
)"
R"(        vstore16(h1, 0, la[1] + lane * 16);
)"
R"(        sub_group_barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        mat_a_t a0 = qcom_coop_mat_load(la[0], CLK_COOPERATIVE_MATRIX_LAYOUT_ROW_MAJOR_QCOM, 16);
)"
R"(        mat_a_t a1 = qcom_coop_mat_load(la[1], CLK_COOPERATIVE_MATRIX_LAYOUT_ROW_MAJOR_QCOM, 16);
)"
R"(        sub_group_barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        mat_b_t b0 = qcom_coop_mat_load(bp + k0,      CLK_COOPERATIVE_MATRIX_LAYOUT_COLUMN_MAJOR_QCOM, ne00);
)"
R"(        mat_b_t b1 = qcom_coop_mat_load(bp + k0 + 16, CLK_COOPERATIVE_MATRIX_LAYOUT_COLUMN_MAJOR_QCOM, ne00);
)"
R"(        acc = qcom_coop_mat_mulAdd(a0, b0, acc, CLK_COOPERATIVE_MATRIX_OPERAND_NONE_QCOM);
)"
R"(        acc = qcom_coop_mat_mulAdd(a1, b1, acc, CLK_COOPERATIVE_MATRIX_OPERAND_NONE_QCOM);
)"
R"(    }
)"
R"(
)"
R"(    qcom_coop_mat_store(lc, acc, CLK_COOPERATIVE_MATRIX_LAYOUT_ROW_MAJOR_QCOM, 32);
)"
R"(
)"
R"(    // the work-group is one subgroup; a full barrier is ~5% slower
)"
R"(    sub_group_barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    const uint16 ix0 = vload16(0, out_idx);
)"
R"(    const uint16 ix1 = vload16(1, out_idx);
)"
R"(
)"
R"(    const bool wr = row + lane < ne01;
)"
R"(    const float16 c0 = vload16(0, lc + lane * 32);
)"
R"(    const float16 c1 = vload16(1, lc + lane * 32);
)"
R"(    STORE_C16(c0, ix0)
)"
R"(    STORE_C16(c1, ix1)
)"
R"(}
)"
