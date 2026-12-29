R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(
)"
R"(#ifdef cl_qcom_reqd_sub_group_size
)"
R"(#pragma OPENCL EXTENSION cl_qcom_reqd_sub_group_size : enable
)"
R"(#define ADRENO_GPU 1
)"
R"(#define REQD_SUBGROUP_SIZE_64 __attribute__((qcom_reqd_sub_group_size("half")))
)"
R"(#endif
)"
R"(
)"
R"(#define QK8_0 32
)"
R"(#define N_SIMDGROUP 4
)"
R"(
)"
R"(#define dequantizeBlockAccum_ns_sgbroadcast_1(total_sums, bits8, scale, y) \
)"
R"(    float shared_y; \
)"
R"(    char elem; \
)"
R"(                                             \
)"
R"(    shared_y = sub_group_broadcast(y.s0, 0); \
)"
R"(    elem = (char)(bits8.s0 & 0x000000FF); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s1, 0); \
)"
R"(    elem = (char)((bits8.s0 & 0x0000FF00) >> 8); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s2, 0); \
)"
R"(    elem = (char)((bits8.s0 & 0x00FF0000) >> 16); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s3, 0); \
)"
R"(    elem = (char)((bits8.s0 & 0xFF000000) >> 24); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(                                             \
)"
R"(    shared_y = sub_group_broadcast(y.s4, 0); \
)"
R"(    elem = (char)(bits8.s1 & 0x000000FF); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s5, 0); \
)"
R"(    elem = (char)((bits8.s1 & 0x0000FF00) >> 8); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s6, 0); \
)"
R"(    elem = (char)((bits8.s1 & 0x00FF0000) >> 16); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s7, 0); \
)"
R"(    elem = (char)((bits8.s1 & 0xFF000000) >> 24); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(                                             \
)"
R"(    shared_y = sub_group_broadcast(y.s0, 1); \
)"
R"(    elem = (char)(bits8.s2 & 0x000000FF); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s1, 1); \
)"
R"(    elem = (char)((bits8.s2 & 0x0000FF00) >> 8); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s2, 1); \
)"
R"(    elem = (char)((bits8.s2 & 0x00FF0000) >> 16); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s3, 1); \
)"
R"(    elem = (char)((bits8.s2 & 0xFF000000) >> 24); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(                                             \
)"
R"(    shared_y = sub_group_broadcast(y.s4, 1); \
)"
R"(    elem = (char)(bits8.s3 & 0x000000FF); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s5, 1); \
)"
R"(    elem = (char)((bits8.s3 & 0x0000FF00) >> 8); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s6, 1); \
)"
R"(    elem = (char)((bits8.s3 & 0x00FF0000) >> 16); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s7, 1); \
)"
R"(    elem = (char)((bits8.s3 & 0xFF000000) >> 24); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(                                             \
)"
R"(    shared_y = sub_group_broadcast(y.s0, 2); \
)"
R"(    elem = (char)(bits8.s4 & 0x000000FF); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s1, 2); \
)"
R"(    elem = (char)((bits8.s4 & 0x0000FF00) >> 8); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s2, 2); \
)"
R"(    elem = (char)((bits8.s4 & 0x00FF0000) >> 16); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s3, 2); \
)"
R"(    elem = (char)((bits8.s4 & 0xFF000000) >> 24); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(                                             \
)"
R"(    shared_y = sub_group_broadcast(y.s4, 2); \
)"
R"(    elem = (char)(bits8.s5 & 0x000000FF); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s5, 2); \
)"
R"(    elem = (char)((bits8.s5 & 0x0000FF00) >> 8); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s6, 2); \
)"
R"(    elem = (char)((bits8.s5 & 0x00FF0000) >> 16); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s7, 2); \
)"
R"(    elem = (char)((bits8.s5 & 0xFF000000) >> 24); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(                                             \
)"
R"(    shared_y = sub_group_broadcast(y.s0, 3); \
)"
R"(    elem = (char)(bits8.s6 & 0x000000FF); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s1, 3); \
)"
R"(    elem = (char)((bits8.s6 & 0x0000FF00) >> 8); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s2, 3); \
)"
R"(    elem = (char)((bits8.s6 & 0x00FF0000) >> 16); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s3, 3); \
)"
R"(    elem = (char)((bits8.s6 & 0xFF000000) >> 24); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(                                             \
)"
R"(    shared_y = sub_group_broadcast(y.s4, 3); \
)"
R"(    elem = (char)(bits8.s7 & 0x000000FF); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s5, 3); \
)"
R"(    elem = (char)((bits8.s7 & 0x0000FF00) >> 8); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s6, 3); \
)"
R"(    elem = (char)((bits8.s7 & 0x00FF0000) >> 16); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(    shared_y = sub_group_broadcast(y.s7, 3); \
)"
R"(    elem = (char)((bits8.s7 & 0xFF000000) >> 24); \
)"
R"(    total_sums += convert_int(elem) * scale * shared_y; \
)"
R"(
)"
R"(// ============================================================================
)"
R"(// Split-K variant for small-M decode GEMVs.
)"
R"(// ----------------------------------------------------------------------------
)"
R"(// The base kernel below puts one output row per lane and splits K only across
)"
R"(// the N_SIMDGROUP subgroups of a single workgroup, so M=512 yields M/64 = 8
)"
R"(// workgroups -- half the compute units on a 16-CU X2 sit idle, and the kernel
)"
R"(// measures ~48 GB/s against the ~122 GB/s the larger projections reach in the
)"
R"(// same graph. Here each (kslice, subgroup) pair reduces a disjoint set of
)"
R"(// K-blocks into partial[kslice * M + row]; kernel_gemv_splitk_reduce_f32 (in
)"
R"(// gemv_noshuffle_q4_k_f32.cl) sums the slices. Same operand order within a
)"
R"(// slice as the base kernel; only the cross-slice grouping differs.
)"
R"(//
)"
R"(// Placed BEFORE the base kernel deliberately: on A6X no kernel may be defined
)"
R"(// after one that uses a subgroup builtin, or it silently miscompiles.
)"
R"(// ============================================================================
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(__kernel void kernel_gemv_noshuffle_q8_0_f32_splitk(
)"
R"(        __read_only  image1d_buffer_t src0_q,   // quantized A (weights)
)"
R"(        global half  * src0_d,                  // A scales
)"
R"(        __read_only  image1d_buffer_t src1,     // B (activations)
)"
R"(        global float * partial,                 // [ksplit * M], slice-major
)"
R"(        int ne00,                               // K
)"
R"(        int ne01)                               // M
)"
R"({
)"
R"(    uint groupId = get_local_id(1);
)"
R"(    uint gid     = get_global_id(0);
)"
R"(    ushort slid  = get_sub_group_local_id();
)"
R"(    uint nsg     = get_local_size(1);
)"
R"(    uint ksplit  = get_num_groups(1);
)"
R"(    uint kslice  = get_group_id(1);
)"
R"(
)"
R"(    uint K = ne00;
)"
R"(    uint M = ne01;
)"
R"(
)"
R"(    uint LINE_STRIDE_A  = M;
)"
R"(    // Keep tail lanes active for subgroup ops, but read a valid weight row.
)"
R"(    uint gid_s = min(gid, LINE_STRIDE_A - 1);
)"
R"(    uint BLOCK_STRIDE_A = 8 * M;   // physical, independent of the K-split
)"
R"(
)"
R"(    __private uint8  regA;
)"
R"(    __private half   regS;
)"
R"(    __private float8 regB;
)"
R"(    __private float  totalSum = (float)(0.0f);
)"
R"(
)"
R"(    #pragma unroll 1
)"
R"(    for (uint k = kslice * nsg + groupId; k < (K / QK8_0); k += ksplit * nsg) {
)"
R"(        regS = src0_d[gid_s + k * LINE_STRIDE_A];
)"
R"(        if (slid < 4) {
)"
R"(            regB.s0123 = read_imagef(src1, (slid * 2 + k * 8));
)"
R"(            regB.s4567 = read_imagef(src1, (1 + slid * 2 + k * 8));
)"
R"(        }
)"
R"(        regA.s0 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 0)).x;
)"
R"(        regA.s1 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 1)).x;
)"
R"(        regA.s2 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 2)).x;
)"
R"(        regA.s3 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 3)).x;
)"
R"(        regA.s4 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 4)).x;
)"
R"(        regA.s5 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 5)).x;
)"
R"(        regA.s6 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 6)).x;
)"
R"(        regA.s7 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 7)).x;
)"
R"(
)"
R"(        dequantizeBlockAccum_ns_sgbroadcast_1(totalSum, regA, convert_float(regS), regB);
)"
R"(    }
)"
R"(
)"
R"(    // Intra-workgroup reduce across this K-slice's subgroups. Sized for
)"
R"(    // nsg <= 8; the host never dispatches more.
)"
R"(    __local float reduceLM[SIMDGROUP_WIDTH * 7];
)"
R"(    if (groupId > 0) {
)"
R"(        reduceLM[SIMDGROUP_WIDTH * (groupId - 1) + slid] = totalSum;
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    if (groupId == 0) {
)"
R"(        for (uint i = 0; i < nsg - 1; ++i) {
)"
R"(            totalSum += reduceLM[SIMDGROUP_WIDTH * i + slid];
)"
R"(        }
)"
R"(        // x-grid is padded to CEIL_DIV(M,wave)*wave; guard the tail rows.
)"
R"(        if (gid < M) {
)"
R"(            partial[kslice * M + gid] = totalSum;
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(// Multi-column (n_cols in [2..4]) variant of the decode GEMV below, for the spec/MTP
)"
R"(// verify batch: each block's weights are loaded once and reused across the columns.
)"
R"(// Per column the operand order matches the decode GEMV.
)"
R"(#define MC_COL_Q8_0(ts, c) \
)"
R"(    { if (slid < 4) { regB.s0123 = read_imagef(src1, (c)*COL_STRIDE     + slid*2 + k*8); \
)"
R"(                      regB.s4567 = read_imagef(src1, (c)*COL_STRIDE + 1 + slid*2 + k*8); } \
)"
R"(      dequantizeBlockAccum_ns_sgbroadcast_1(ts, regA, scale, regB); }
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(__kernel void kernel_gemv_noshuffle_q8_0_f32_mc(
)"
R"(        __read_only  image1d_buffer_t src0_q,  // quantized A
)"
R"(        global half  * src0_d,                 // A scales
)"
R"(        __read_only  image1d_buffer_t src1,    // B, n_cols columns of K
)"
R"(        global float * dst,                    // C, column-major [M x n_cols]
)"
R"(        ulong offsetd,
)"
R"(        int ne00,                              // K
)"
R"(        int ne01,                              // M
)"
R"(        int n_cols)
)"
R"({
)"
R"(    uint groupId = get_local_id(1);
)"
R"(    uint gid     = get_global_id(0);
)"
R"(    ushort slid  = get_sub_group_local_id();
)"
R"(
)"
R"(    uint K = ne00;
)"
R"(    uint M = ne01;
)"
R"(
)"
R"(    uint LINE_STRIDE_A  = M;
)"
R"(    // Keep tail lanes active for subgroup ops, but read a valid weight row.
)"
R"(    uint gid_s = min(gid, LINE_STRIDE_A - 1);
)"
R"(    uint BLOCK_STRIDE_A = 8 * M;
)"
R"(    uint COL_STRIDE     = K / 4;   // float4 pixels per activation column
)"
R"(
)"
R"(    __private uint8  regA;
)"
R"(    __private float8 regB;
)"
R"(
)"
R"(    __private float ts0 = 0.0f;
)"
R"(    __private float ts1 = 0.0f;
)"
R"(    __private float ts2 = 0.0f;
)"
R"(    __private float ts3 = 0.0f;
)"
R"(
)"
R"(    #pragma unroll 1
)"
R"(    for (uint k = groupId; k < (K / QK8_0); k += N_SIMDGROUP) {
)"
R"(        float scale = convert_float(src0_d[gid_s + k * LINE_STRIDE_A]);
)"
R"(
)"
R"(        regA.s0 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 0)).x;
)"
R"(        regA.s1 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 1)).x;
)"
R"(        regA.s2 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 2)).x;
)"
R"(        regA.s3 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 3)).x;
)"
R"(        regA.s4 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 4)).x;
)"
R"(        regA.s5 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 5)).x;
)"
R"(        regA.s6 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 6)).x;
)"
R"(        regA.s7 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 7)).x;
)"
R"(
)"
R"(        MC_COL_Q8_0(ts0, 0);
)"
R"(        MC_COL_Q8_0(ts1, 1);
)"
R"(        if (n_cols > 2) MC_COL_Q8_0(ts2, 2);
)"
R"(        if (n_cols > 3) MC_COL_Q8_0(ts3, 3);
)"
R"(    }
)"
R"(
)"
R"(    // reduction in local memory, assumes #wave=4
)"
R"(    __local float4 reduceLM[SIMDGROUP_WIDTH * 3];
)"
R"(    float4 acc = (float4)(ts0, ts1, ts2, ts3);
)"
R"(    if (groupId == 1) reduceLM[SIMDGROUP_WIDTH * 0 + slid] = acc;
)"
R"(    if (groupId == 2) reduceLM[SIMDGROUP_WIDTH * 1 + slid] = acc;
)"
R"(    if (groupId == 3) reduceLM[SIMDGROUP_WIDTH * 2 + slid] = acc;
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    if (groupId == 0) {
)"
R"(        acc += reduceLM[SIMDGROUP_WIDTH * 0 + slid];
)"
R"(        acc += reduceLM[SIMDGROUP_WIDTH * 1 + slid];
)"
R"(        acc += reduceLM[SIMDGROUP_WIDTH * 2 + slid];
)"
R"(        dst = (global float*)((global char*)dst + offsetd);
)"
R"(        if (gid < M) {
)"
R"(            dst[0 * M + gid] = acc.s0;
)"
R"(            dst[1 * M + gid] = acc.s1;
)"
R"(            if (n_cols > 2) dst[2 * M + gid] = acc.s2;
)"
R"(            if (n_cols > 3) dst[3 * M + gid] = acc.s3;
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(#undef MC_COL_Q8_0
)"
R"(
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(__kernel void kernel_gemv_noshuffle_q8_0_f32(
)"
R"(        __read_only  image1d_buffer_t src0_q,  // quantized A
)"
R"(        global half  * src0_d,  // A scales
)"
R"(        __read_only  image1d_buffer_t src1,    // B
)"
R"(        ulong offset1,            // offset to B (0)
)"
R"(        global float * dst,     // C
)"
R"(        ulong offsetd,            // offset to C
)"
R"(        int ne00,               // K
)"
R"(        int ne01,               // M
)"
R"(        int ne02,               // 1
)"
R"(        int ne10,               // K
)"
R"(        int ne12,               // 1
)"
R"(        int ne0,                // M
)"
R"(        int ne1,                // N
)"
R"(        int r2,                 // 1
)"
R"(        int r3)
)"
R"({
)"
R"(    uint groupId = get_local_id(1);
)"
R"(    uint gid     = get_global_id(0);
)"
R"(    ushort slid    = get_sub_group_local_id();
)"
R"(
)"
R"(    uint K = ne00;
)"
R"(    uint M = ne01;
)"
R"(
)"
R"(    uint LINE_STRIDE_A = M;
)"
R"(    // Keep tail lanes active for subgroup ops, but read a valid weight row.
)"
R"(    uint gid_s = min(gid, LINE_STRIDE_A - 1);
)"
R"(    uint BLOCK_STRIDE_A = 8 * M;   // 32 / 4 = 8
)"
R"(
)"
R"(    __private uint8     regA;
)"
R"(    __private half      regS;
)"
R"(    __private float8    regB;
)"
R"(
)"
R"(    __private float totalSum = (float)(0.0f);
)"
R"(
)"
R"(    // loop along K in block granularity, skip 4 blocks every iter
)"
R"(    #pragma unroll 1 /* tell compiler not to unroll */
)"
R"(    for (uint k = groupId; k < (K / QK8_0); k += N_SIMDGROUP) {
)"
R"(        regS = src0_d[gid_s + k * LINE_STRIDE_A]; // each fiber loads the scale of one row
)"
R"(        // first 4 fibers in each wave load 8 B values to its private scope
)"
R"(        if (slid < 4) {
)"
R"(            regB.s0123 = read_imagef(src1, (slid * 2 + k * 8));
)"
R"(            regB.s4567 = read_imagef(src1, (1 + slid * 2 + k * 8));
)"
R"(        }
)"
R"(
)"
R"(        // load weights for one block in consecutive rows
)"
R"(        regA.s0 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 0)).x;
)"
R"(        regA.s1 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 1)).x;
)"
R"(        regA.s2 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 2)).x;
)"
R"(        regA.s3 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 3)).x;
)"
R"(        regA.s4 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 4)).x;
)"
R"(        regA.s5 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 5)).x;
)"
R"(        regA.s6 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 6)).x;
)"
R"(        regA.s7 = read_imageui(src0_q, (gid_s + k * BLOCK_STRIDE_A + LINE_STRIDE_A * 7)).x;
)"
R"(
)"
R"(        dequantizeBlockAccum_ns_sgbroadcast_1(totalSum, regA, convert_float(regS), regB);
)"
R"(    }
)"
R"(
)"
R"(    // reduction in local memory, assumes #wave=4
)"
R"(    __local float reduceLM[SIMDGROUP_WIDTH * 3];
)"
R"(    if (groupId == 1) reduceLM[SIMDGROUP_WIDTH * 0 + slid] = totalSum;
)"
R"(    if (groupId == 2) reduceLM[SIMDGROUP_WIDTH * 1 + slid] = totalSum;
)"
R"(    if (groupId == 3) reduceLM[SIMDGROUP_WIDTH * 2 + slid] = totalSum;
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    if (groupId == 0) totalSum += reduceLM[SIMDGROUP_WIDTH * 0 + slid];
)"
R"(    if (groupId == 0) totalSum += reduceLM[SIMDGROUP_WIDTH * 1 + slid];
)"
R"(    if (groupId == 0) totalSum += reduceLM[SIMDGROUP_WIDTH * 2 + slid];
)"
R"(
)"
R"(    // 1 outputs per fiber in wave 0
)"
R"(    if (groupId == 0) {
)"
R"(        dst = (global float*)((global char*)dst + offsetd);
)"
R"(        // Guard the output row. The x-grid is padded to CEIL_DIV(M,wavesize)*wavesize,
)"
R"(        // so when ne01 is not a multiple of the wave size the tail work-items run past
)"
R"(        // row ne01 and would overrun dst into the adjacent tensor. No-op / byte-identical
)"
R"(        // when ne01 is wave-aligned (no padding).
)"
R"(        if (gid < M) dst[gid] = totalSum;
)"
R"(    }
)"
R"(}
)"
