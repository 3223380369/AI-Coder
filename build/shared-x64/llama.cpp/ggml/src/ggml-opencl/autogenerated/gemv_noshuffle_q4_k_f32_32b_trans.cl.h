R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(#pragma OPENCL EXTENSION cl_qcom_reqd_sub_group_size : enable
)"
R"(
)"
R"(#define QK_K 256
)"
R"(#define K_SCALE_SIZE 12
)"
R"(#define N_SIMDGROUP 8
)"
R"(#define SIMDGROUP_WIDTH 64
)"
R"(
)"
R"(inline void get_scale_min_k4(
)"
R"(    int j,
)"
R"(    global const uchar * q,
)"
R"(    uint stride,
)"
R"(    uchar * d,
)"
R"(    uchar * m
)"
R"() {
)"
R"(    if (j < 4) {
)"
R"(        *d = q[j*stride]     & 63;
)"
R"(        *m = q[(j+4)*stride] & 63;
)"
R"(    } else {
)"
R"(        *d = (q[(j+4)*stride] & 0x0F) | ((q[(j-4)*stride] & 0xC0) >> 2);
)"
R"(        *m = ((q[(j+4)*stride] >> 4) & 0x0F) | ((q[j*stride] & 0xC0) >> 2);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(static inline float8 q4_k_to_fp32_packed8(ushort2 q4x8, float scale, float minv) {
)"
R"(    float8 fp32x8;
)"
R"(    fp32x8.s0 = (q4x8.s0 & 0x000F) * scale - minv;
)"
R"(    fp32x8.s1 = ((q4x8.s0 & 0x00F0) >> 4) * scale - minv;
)"
R"(    fp32x8.s2 = ((q4x8.s0 & 0x0F00) >> 8) * scale - minv;
)"
R"(    fp32x8.s3 = ((q4x8.s0 & 0xF000) >> 12) * scale - minv;
)"
R"(    fp32x8.s4 = (q4x8.s1 & 0x000F) * scale - minv;
)"
R"(    fp32x8.s5 = ((q4x8.s1 & 0x00F0) >> 4) * scale - minv;
)"
R"(    fp32x8.s6 = ((q4x8.s1 & 0x0F00) >> 8) * scale - minv;
)"
R"(    fp32x8.s7 = ((q4x8.s1 & 0xF000) >> 12) * scale - minv;
)"
R"(    return fp32x8;
)"
R"(}
)"
R"(
)"
R"(__attribute__((qcom_reqd_sub_group_size("half")))
)"
R"(__kernel void gemv_noshuffle_q4_k_f32_32b_trans(
)"
R"(    read_only image1d_buffer_t src0_q,
)"
R"(    __global half *         src0_d,
)"
R"(    __global half *         src0_dm,
)"
R"(    __global uchar *        src0_s,
)"
R"(    __read_only image1d_buffer_t src1,
)"
R"(    __global float *        dst,
)"
R"(    ulong                   offsetd,
)"
R"(    int                     ne00,
)"
R"(    int                     ne01
)"
R"() {
)"
R"(    uint i01  = get_global_id(0);
)"
R"(    uint sgid = get_local_id(1);
)"
R"(    uint slid = get_sub_group_local_id();
)"
R"(
)"
R"(    int num_subblocks   = ne00 / 32;
)"
R"(
)"
R"(    __private float sum = 0.0f;
)"
R"(
)"
R"(    // Loop over sub-blocks of 32 elements, N_SIMDGROUP sub-blocks per iter
)"
R"(    for (uint ib = sgid; ib < num_subblocks; ib += N_SIMDGROUP) {
)"
R"(        uint sb = ib / 8;
)"
R"(        uint j  = ib % 8;
)"
R"(
)"
R"(        // Load d and dmin for this super-block
)"
R"(        half d_val  = src0_d[sb * ne01 + i01];
)"
R"(        half dm_val = src0_dm[sb * ne01 + i01];
)"
R"(
)"
R"(        // Load sub-block scale and min. s is transposed [nb][12][M]; stride ne01 per code.
)"
R"(        global const uchar * sc = src0_s + sb * K_SCALE_SIZE * ne01 + i01;
)"
R"(        uchar sv, mn;
)"
R"(        get_scale_min_k4(j, sc, ne01, &sv, &mn);
)"
R"(
)"
R"(        float scale = (float)d_val * (float)sv;
)"
R"(        float minv  = (float)dm_val * (float)mn;
)"
R"(
)"
R"(        // Load 4 uints of quants (32 nibbles = 32 elements), column-major stride ne01
)"
R"(        uint q_base = ib * ne01 * 4 + i01;
)"
R"(
)"
R"(        uint4 regQ;
)"
R"(        regQ.s0 = read_imageui(src0_q, q_base).x;
)"
R"(        regQ.s1 = read_imageui(src0_q, q_base + ne01).x;
)"
R"(        regQ.s2 = read_imageui(src0_q, q_base + ne01 * 2).x;
)"
R"(        regQ.s3 = read_imageui(src0_q, q_base + ne01 * 3).x;
)"
R"(
)"
R"(        // Load activations: 32 floats = 8 float4s
)"
R"(        uint y_offset = ib * 8;
)"
R"(
)"
R"(        float4 y_local = (slid < 8) ? read_imagef(src1, (y_offset + slid)) : (float4)0.0f;
)"
R"(        float4 y0 = sub_group_broadcast(y_local, 0);
)"
R"(        float4 y1 = sub_group_broadcast(y_local, 1);
)"
R"(        float4 y2 = sub_group_broadcast(y_local, 2);
)"
R"(        float4 y3 = sub_group_broadcast(y_local, 3);
)"
R"(        float4 y4 = sub_group_broadcast(y_local, 4);
)"
R"(        float4 y5 = sub_group_broadcast(y_local, 5);
)"
R"(        float4 y6 = sub_group_broadcast(y_local, 6);
)"
R"(        float4 y7 = sub_group_broadcast(y_local, 7);
)"
R"(
)"
R"(        float8 fp32x8 = q4_k_to_fp32_packed8(as_ushort2(regQ.s0), scale, minv);
)"
R"(        float4 acc = y0 * fp32x8.lo;
)"
R"(        acc += y1 * fp32x8.hi;
)"
R"(
)"
R"(        fp32x8 = q4_k_to_fp32_packed8(as_ushort2(regQ.s1), scale, minv);
)"
R"(        acc += y2 * fp32x8.lo;
)"
R"(        acc += y3 * fp32x8.hi;
)"
R"(
)"
R"(        fp32x8 = q4_k_to_fp32_packed8(as_ushort2(regQ.s2), scale, minv);
)"
R"(        acc += y4 * fp32x8.lo;
)"
R"(        acc += y5 * fp32x8.hi;
)"
R"(
)"
R"(        fp32x8 = q4_k_to_fp32_packed8(as_ushort2(regQ.s3), scale, minv);
)"
R"(        acc += y6 * fp32x8.lo;
)"
R"(        acc += y7 * fp32x8.hi;
)"
R"(
)"
R"(        sum += ((acc.s0 + acc.s1) + (acc.s2 + acc.s3));
)"
R"(    }
)"
R"(
)"
R"(    // reduction in local memory over N_SIMDGROUP subgroups
)"
R"(    __local float reduceLM[SIMDGROUP_WIDTH * (N_SIMDGROUP - 1)];
)"
R"(    if (sgid > 0) {
)"
R"(        reduceLM[SIMDGROUP_WIDTH * (sgid - 1) + slid] = sum;
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    if (sgid == 0) {
)"
R"(        for (uint i = 0; i < N_SIMDGROUP - 1; ++i) {
)"
R"(            sum += reduceLM[SIMDGROUP_WIDTH * i + slid];
)"
R"(        }
)"
R"(    }
)"
R"(
)"
R"(    // 1 output per thread in subgroup 0
)"
R"(    if (sgid == 0) {
)"
R"(        dst = dst + (offsetd >> 2);
)"
R"(        dst[i01] = sum;
)"
R"(    }
)"
R"(}
)"
