R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_qcom_kernel_cooperative_matrix : enable
)"
R"(
)"
R"(// MoE mxfp4 x f32 GEMM with cl_qcom_kernel_cooperative_matrix: m64n32k16, f16 in, f32 accumulate.
)"
R"(// One wave computes 64 weight rows x one tile of 32 token slots, like kernel_gemm_moe_mxfp4_f32_ns.
)"
R"(// A is the transposed mxfp4 weight of kernel_convert_block_mxfp4_trans4_ns, dequantized in registers.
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
R"(// 8 E2M1 nibbles -> f16 in k order 0 4 1 5 2 6 3 7 (kernel_moe_reorder_b_f16 writes B in the same order).
)"
R"(// The bits s e1 e0 m go to f16 bits 15, 11, 10, 9: this is the E2M1 value times 2^-14 for all codes
)"
R"(// (e1 e0 = 0 gives the f16 subnormal), d holds the 2^14.
)"
R"(inline half8 mxfp4_to_f16x8(uint v, half d) {
)"
R"(    uint4 t;
)"
R"(    t.s0 = ((v << 9) & 0x0E000E00) | ((v << 12) & 0x80008000);
)"
R"(    t.s1 = ((v << 5) & 0x0E000E00) | ((v <<  8) & 0x80008000);
)"
R"(    t.s2 = ((v << 1) & 0x0E000E00) | ((v <<  4) & 0x80008000);
)"
R"(    t.s3 = ((v >> 3) & 0x0E000E00) | ( v        & 0x80008000);
)"
R"(    return as_half8(t) * d;
)"
R"(}
)"
R"(
)"
R"(#define STORE_C(t, v) { \
)"
R"(        const uint idx = src2[col + (t)]; \
)"
R"(        if (idx != 0xFFFFFFFFu && wr) { \
)"
R"(            write_imagef(dst, (int)(idx * ne01 + row + lane), (v)); \
)"
R"(        } }
)"
R"(
)"
R"(// Same arguments as kernel_gemm_moe_mxfp4_f32_ns, except src1 is the f16 buffer of kernel_moe_reorder_b_f16.
)"
R"(// global size (64, ne01/64 rounded up, max tiles), local size (64, 1, 1)
)"
R"(__attribute__((reqd_work_group_size(64, 1, 1)))
)"
R"(kernel void kernel_gemm_moe_mxfp4_f32_ns_coopmat(
)"
R"(        __read_only  image1d_buffer_t src0_q,    // A: [E][K/8][M] u32, 8 E2M1 in natural k order
)"
R"(        __global     uchar *          src0_d,    // A: [E][K/32][M] e8m0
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
R"(    uint qoff = expert * (ne00 / 8)  * ne01 + rl;
)"
R"(    uint eoff = expert * (ne00 / 32) * ne01 + rl;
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
R"(#pragma unroll 1
)"
R"(    for (uint k0 = 0; k0 < ne00; k0 += 32) {
)"
R"(        uint4 q;
)"
R"(        q.s0 = read_imageui(src0_q, (int)(qoff           )).x;
)"
R"(        q.s1 = read_imageui(src0_q, (int)(qoff +     ne01)).x;
)"
R"(        q.s2 = read_imageui(src0_q, (int)(qoff + 2 * ne01)).x;
)"
R"(        q.s3 = read_imageui(src0_q, (int)(qoff + 3 * ne01)).x;
)"
R"(        const uint e = src0_d[eoff];
)"
R"(        qoff += 4 * ne01;
)"
R"(        eoff += ne01;
)"
R"(
)"
R"(        // 2^(e - 127 + 14) overflows f16 for e > 128 (gpt-oss ffn_down_exps has e up to 136): second factor
)"
R"(        const half d = (half)(as_float(min(e, 128u) << 23) * 16384.0f);
)"
R"(        half16 h0 = (half16)(mxfp4_to_f16x8(q.s0, d), mxfp4_to_f16x8(q.s1, d));
)"
R"(        half16 h1 = (half16)(mxfp4_to_f16x8(q.s2, d), mxfp4_to_f16x8(q.s3, d));
)"
R"(        if (e > 128) {
)"
R"(            const half d2 = (half)as_float((e - 1) << 23);
)"
R"(            h0 *= d2;
)"
R"(            h1 *= d2;
)"
R"(        }
)"
R"(        vstore16(h0, 0, la[0] + lane * 16);
)"
R"(        vstore16(h1, 0, la[1] + lane * 16);
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(        mat_a_t a0 = qcom_coop_mat_load(la[0], CLK_COOPERATIVE_MATRIX_LAYOUT_ROW_MAJOR_QCOM, 16);
)"
R"(        mat_a_t a1 = qcom_coop_mat_load(la[1], CLK_COOPERATIVE_MATRIX_LAYOUT_ROW_MAJOR_QCOM, 16);
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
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
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    const bool wr = row + lane < ne01;
)"
R"(    const local float * cr = lc + lane * 32;
)"
R"(#pragma unroll
)"
R"(    for (uint t = 0; t < 32; t++) {
)"
R"(        STORE_C(t, cr[t])
)"
R"(    }
)"
R"(}
)"
