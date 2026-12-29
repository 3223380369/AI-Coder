R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(#ifdef cl_intel_subgroups
)"
R"(#pragma OPENCL EXTENSION cl_intel_subgroups : enable
)"
R"(#else
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(#endif
)"
R"(
)"
R"(#ifdef cl_intel_required_subgroup_size
)"
R"(#pragma OPENCL EXTENSION cl_intel_required_subgroup_size : enable
)"
R"(#define INTEL_GPU 1
)"
R"(#define REQD_SUBGROUP_SIZE_16 __attribute__((intel_reqd_sub_group_size(16)))
)"
R"(#define REQD_SUBGROUP_SIZE_32 __attribute__((intel_reqd_sub_group_size(32)))
)"
R"(#elif defined(cl_qcom_reqd_sub_group_size)
)"
R"(#pragma OPENCL EXTENSION cl_qcom_reqd_sub_group_size : enable
)"
R"(#define ADRENO_GPU 1
)"
R"(#define REQD_SUBGROUP_SIZE_64  __attribute__((qcom_reqd_sub_group_size("half")))
)"
R"(#define REQD_SUBGROUP_SIZE_128 __attribute__((qcom_reqd_sub_group_size("full")))
)"
R"(#endif
)"
R"(
)"
R"(#ifdef cl_khr_subgroup_shuffle
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroup_shuffle : enable
)"
R"(#define HAS_SUBGROUP_SHUFFLE 1
)"
R"(#elif defined(cl_qcom_subgroup_shuffle)
)"
R"(#pragma OPENCL EXTENSION cl_qcom_subgroup_shuffle : enable
)"
R"(#define HAS_SUBGROUP_SHUFFLE 1
)"
R"(// Adreno compilers that expose only cl_qcom_subgroup_shuffle do not declare the KHR
)"
R"(// name, so calling it is an implicit declaration and the program fails to build.
)"
R"(// Route it to the qcom builtin.
)"
R"(#define sub_group_shuffle_xor(val, mask) qcom_sub_group_shuffle_xor((val), (mask), CLK_SUB_GROUP_SHUFFLE_WIDTH_WAVE_SIZE_QCOM, 0.0f)
)"
R"(#endif
)"
R"(
)"
R"(#define N_K_ROWS_GQA   16
)"
R"(#define GQA_RATIO_GQA  8
)"
R"(#define LANES_PER_QH   8
)"
R"(#define DK_VEC_GQA     32
)"
R"(
)"
R"(#define N_DV_ROWS_Y8GQA  8
)"
R"(#define GQA_RATIO_Y8GQA  8
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(kernel void kernel_mul_mat_f16_f32_l4_x8_gqa4_img(
)"
R"(        __read_only image1d_buffer_t src0_img,
)"
R"(        global char * src1,
)"
R"(        ulong offset1,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne10,
)"
R"(        int ne11,
)"
R"(        int ne12,
)"
R"(        ulong nb10,
)"
R"(        ulong nb11,
)"
R"(        ulong nb12,
)"
R"(        ulong nb13,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int r2,
)"
R"(        int r3
)"
R"() {
)"
R"(    src1 = (global char *)((global char *)src1 + offset1);
)"
R"(    dst  = (global float*)((global char *)dst  + offsetd);
)"
R"(
)"
R"(    const int sgs_lid = get_sub_group_local_id();
)"
R"(    const int q_id    = sgs_lid >> 3;       // 0..7: which Q-head (8 per WG)
)"
R"(    const int lane_q  = sgs_lid & 7;        // 0..7: lane within Q-head partition
)"
R"(
)"
R"(    const int r0_base = get_group_id(0) * N_K_ROWS_GQA;
)"
R"(    const int im_kv   = get_group_id(2);
)"
R"(
)"
R"(    const int i02 = im_kv % ne02;
)"
R"(    const int i03 = im_kv / ne02;
)"
R"(
)"
R"(    const int q_head_lo = i02 * GQA_RATIO_GQA;
)"
R"(
)"
R"(    __local float4 q_loc[GQA_RATIO_GQA * DK_VEC_GQA];
)"
R"(    #pragma unroll
)"
R"(    for (int qh = 0; qh < GQA_RATIO_GQA; ++qh) {
)"
R"(        const int qh_idx = q_head_lo + qh;
)"
R"(        global float4 * y4 = (global float4 *)(src1 + qh_idx * nb12 + i03 * nb13);
)"
R"(        if (sgs_lid < DK_VEC_GQA) {
)"
R"(            q_loc[qh * DK_VEC_GQA + sgs_lid] = y4[sgs_lid];
)"
R"(        }
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    const int pitch_px_row  = (int)(nb01 >> 4);
)"
R"(    const int pitch_px_head = (int)(nb02 >> 4);
)"
R"(    const int pitch_px_n13  = (int)(nb03 >> 4);
)"
R"(
)"
R"(    const int head_px_base = i02 * pitch_px_head + (i03 / r3) * pitch_px_n13;
)"
R"(
)"
R"(    #pragma unroll
)"
R"(    for (int dr = 0; dr < N_K_ROWS_GQA; ++dr) {
)"
R"(        const int r0 = r0_base + dr;
)"
R"(        const int row_px_base = r0 * pitch_px_row + head_px_base;
)"
R"(
)"
R"(        float sumf = 0.0f;
)"
R"(        #pragma unroll
)"
R"(        for (int t = 0; t < 2; ++t) {
)"
R"(            const int p = lane_q + t * LANES_PER_QH;          // pixel idx in row, 0..15
)"
R"(            const half8 k8 = as_half8(read_imagef(src0_img, row_px_base + p));
)"
R"(            const int   i0 = 2 * p;                            // first half4 idx
)"
R"(            const float4 qa = q_loc[q_id * DK_VEC_GQA + i0    ];
)"
R"(            const float4 qb = q_loc[q_id * DK_VEC_GQA + i0 + 1];
)"
R"(            sumf += convert_float(k8.s0) * qa.s0
)"
R"(                  + convert_float(k8.s1) * qa.s1
)"
R"(                  + convert_float(k8.s2) * qa.s2
)"
R"(                  + convert_float(k8.s3) * qa.s3
)"
R"(                  + convert_float(k8.s4) * qb.s0
)"
R"(                  + convert_float(k8.s5) * qb.s1
)"
R"(                  + convert_float(k8.s6) * qb.s2
)"
R"(                  + convert_float(k8.s7) * qb.s3;
)"
R"(        }
)"
R"(
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 4);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 2);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 1);
)"
R"(
)"
R"(        if (lane_q == 0) {
)"
R"(            const int im_out = i03 * ne12 + (q_head_lo + q_id);
)"
R"(            dst[im_out * ne1 * ne0 + r0] = sumf;
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(kernel void kernel_mul_mat_f16_f32_l4_y8_gqa_img(
)"
R"(        __read_only image1d_buffer_t src0_img,
)"
R"(        global char * src1,
)"
R"(        ulong offset1,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne10,
)"
R"(        int ne11,
)"
R"(        int ne12,
)"
R"(        ulong nb10,
)"
R"(        ulong nb11,
)"
R"(        ulong nb12,
)"
R"(        ulong nb13,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int r2,
)"
R"(        int r3
)"
R"() {
)"
R"(    src1 = (global char *)((global char *)src1 + offset1);
)"
R"(    dst  = (global float*)((global char *)dst  + offsetd);
)"
R"(
)"
R"(    const int sgs_lid = get_sub_group_local_id();
)"
R"(    const int sgs_sz  = get_max_sub_group_size();
)"
R"(
)"
R"(    const int r0_base = get_group_id(0) * N_DV_ROWS_Y8GQA;
)"
R"(    const int im_kv   = get_group_id(2);
)"
R"(
)"
R"(    const int i02 = im_kv % ne02;
)"
R"(    const int i03 = im_kv / ne02;
)"
R"(
)"
R"(    const int q_head_lo = i02 * GQA_RATIO_Y8GQA;
)"
R"(
)"
R"(    // Q (= softmax(KQ)) base pointers per Q-head
)"
R"(    global float4 * y4_q[GQA_RATIO_Y8GQA];
)"
R"(    #pragma unroll
)"
R"(    for (int qh = 0; qh < GQA_RATIO_Y8GQA; ++qh) {
)"
R"(        const int qh_idx = q_head_lo + qh;
)"
R"(        y4_q[qh] = (global float4 *)(src1 + qh_idx * nb12 + i03 * nb13);
)"
R"(    }
)"
R"(
)"
R"(    const int pitch_px_row  = (int)(nb01 >> 3);
)"
R"(    const int pitch_px_head = (int)(nb02 >> 3);
)"
R"(    const int pitch_px_n13  = (int)(nb03 >> 3);
)"
R"(
)"
R"(    const int head_px_base = i02 * pitch_px_head + (i03 / r3) * pitch_px_n13;
)"
R"(
)"
R"(    // per-DV-row pixel base
)"
R"(    int row_px_base[N_DV_ROWS_Y8GQA];
)"
R"(    #pragma unroll
)"
R"(    for (int o = 0; o < N_DV_ROWS_Y8GQA; ++o) {
)"
R"(        const int r0  = r0_base + o;
)"
R"(        const int r0c = (r0 < ne01) ? r0 : 0;
)"
R"(        row_px_base[o] = r0c * pitch_px_row + head_px_base;
)"
R"(    }
)"
R"(
)"
R"(    float sum[N_DV_ROWS_Y8GQA][GQA_RATIO_Y8GQA] = { {0.0f} };
)"
R"(
)"
R"(    for (int i = sgs_lid; i < ne00 / 4; i += sgs_sz) {
)"
R"(        half4 v[N_DV_ROWS_Y8GQA];
)"
R"(
)"
R"(        #pragma unroll
)"
R"(        for (int o = 0; o < N_DV_ROWS_Y8GQA; ++o) {
)"
R"(            v[o] = read_imageh(src0_img, row_px_base[o] + i);
)"
R"(        }
)"
R"(
)"
R"(        float4 q[GQA_RATIO_Y8GQA];
)"
R"(        #pragma unroll
)"
R"(        for (int qh = 0; qh < GQA_RATIO_Y8GQA; ++qh) {
)"
R"(            q[qh] = y4_q[qh][i];
)"
R"(        }
)"
R"(        // 64 mads.
)"
R"(        #pragma unroll
)"
R"(        for (int o = 0; o < N_DV_ROWS_Y8GQA; ++o) {
)"
R"(            const float4 vf = (float4)(convert_float(v[o].s0),
)"
R"(                                       convert_float(v[o].s1),
)"
R"(                                       convert_float(v[o].s2),
)"
R"(                                       convert_float(v[o].s3));
)"
R"(            #pragma unroll
)"
R"(            for (int qh = 0; qh < GQA_RATIO_Y8GQA; ++qh) {
)"
R"(                sum[o][qh] += vf.s0 * q[qh].s0
)"
R"(                            + vf.s1 * q[qh].s1
)"
R"(                            + vf.s2 * q[qh].s2
)"
R"(                            + vf.s3 * q[qh].s3;
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(
)"
R"(    #pragma unroll
)"
R"(    for (int o = 0; o < N_DV_ROWS_Y8GQA; ++o) {
)"
R"(        const int r0 = r0_base + o;
)"
R"(        #pragma unroll
)"
R"(        for (int qh = 0; qh < GQA_RATIO_Y8GQA; ++qh) {
)"
R"(            const float s = sub_group_reduce_add(sum[o][qh]);
)"
R"(            if (sgs_lid == 0 && r0 < ne01) {
)"
R"(                const int im_out = i03 * ne12 + (q_head_lo + qh);
)"
R"(                dst[im_out * ne1 * ne0 + r0] = s;
)"
R"(            }
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(#define N_K_ROWS_GQA_R4   16
)"
R"(#define GQA_RATIO_R4      4
)"
R"(#define LANES_PER_QH_R4   16    // = 64 / GQA_RATIO_R4
)"
R"(#define DK_VEC_R4         32    // DK / 4 for DK=128
)"
R"(
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(kernel void kernel_mul_mat_f16_f32_l4_x8_gqa_r4_img(
)"
R"(        __read_only image1d_buffer_t src0_img,
)"
R"(        global char * src1,
)"
R"(        ulong offset1,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne10,
)"
R"(        int ne11,
)"
R"(        int ne12,
)"
R"(        ulong nb10,
)"
R"(        ulong nb11,
)"
R"(        ulong nb12,
)"
R"(        ulong nb13,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int r2,
)"
R"(        int r3
)"
R"() {
)"
R"(    src1 = (global char *)((global char *)src1 + offset1);
)"
R"(    dst  = (global float*)((global char *)dst  + offsetd);
)"
R"(
)"
R"(    const int sgs_lid = get_sub_group_local_id();
)"
R"(    const int q_id    = sgs_lid >> 4;       // 0..3
)"
R"(    const int lane_q  = sgs_lid & 15;       // 0..15
)"
R"(
)"
R"(    const int r0_base = get_group_id(0) * N_K_ROWS_GQA_R4;
)"
R"(    const int im_kv   = get_group_id(2);
)"
R"(
)"
R"(    const int i02 = im_kv % ne02;
)"
R"(    const int i03 = im_kv / ne02;
)"
R"(
)"
R"(    const int q_head_lo = i02 * GQA_RATIO_R4;
)"
R"(
)"
R"(    __local float4 q_loc[GQA_RATIO_R4 * DK_VEC_R4];
)"
R"(    #pragma unroll
)"
R"(    for (int qh = 0; qh < GQA_RATIO_R4; ++qh) {
)"
R"(        const int qh_idx = q_head_lo + qh;
)"
R"(        global float4 * y4 = (global float4 *)(src1 + qh_idx * nb12 + i03 * nb13);
)"
R"(        if (sgs_lid < DK_VEC_R4) {
)"
R"(            q_loc[qh * DK_VEC_R4 + sgs_lid] = y4[sgs_lid];
)"
R"(        }
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    const int pitch_px_row  = (int)(nb01 >> 4);
)"
R"(    const int pitch_px_head = (int)(nb02 >> 4);
)"
R"(    const int pitch_px_n13  = (int)(nb03 >> 4);
)"
R"(
)"
R"(    const int head_px_base = i02 * pitch_px_head + (i03 / r3) * pitch_px_n13;
)"
R"(
)"
R"(    #pragma unroll
)"
R"(    for (int dr = 0; dr < N_K_ROWS_GQA_R4; ++dr) {
)"
R"(        const int r0 = r0_base + dr;
)"
R"(        const int row_px_base = r0 * pitch_px_row + head_px_base;
)"
R"(
)"
R"(        const int p = lane_q;
)"
R"(        const half8 k8 = as_half8(read_imagef(src0_img, row_px_base + p));
)"
R"(        const int   i0 = 2 * p;
)"
R"(        const float4 qa = q_loc[q_id * DK_VEC_R4 + i0    ];
)"
R"(        const float4 qb = q_loc[q_id * DK_VEC_R4 + i0 + 1];
)"
R"(
)"
R"(        float sumf =
)"
R"(              convert_float(k8.s0) * qa.s0
)"
R"(            + convert_float(k8.s1) * qa.s1
)"
R"(            + convert_float(k8.s2) * qa.s2
)"
R"(            + convert_float(k8.s3) * qa.s3
)"
R"(            + convert_float(k8.s4) * qb.s0
)"
R"(            + convert_float(k8.s5) * qb.s1
)"
R"(            + convert_float(k8.s6) * qb.s2
)"
R"(            + convert_float(k8.s7) * qb.s3;
)"
R"(
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 8);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 4);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 2);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 1);
)"
R"(
)"
R"(        if (lane_q == 0) {
)"
R"(            const int im_out = i03 * ne12 + (q_head_lo + q_id);
)"
R"(            dst[im_out * ne1 * ne0 + r0] = sumf;
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(#define N_K_ROWS_GQA_R2_DK256   16
)"
R"(#define GQA_RATIO_R2            2
)"
R"(#define LANES_PER_QH_R2         32    // = 64 / GQA_RATIO_R2
)"
R"(#define DK_VEC_DK256            64    // DK / 4 for DK=256
)"
R"(
)"
R"(#ifdef ADRENO_GPU
)"
R"(REQD_SUBGROUP_SIZE_64
)"
R"(#endif
)"
R"(kernel void kernel_mul_mat_f16_f32_l4_x8_gqa_r2_dk256_img(
)"
R"(        __read_only image1d_buffer_t src0_img,
)"
R"(        global char * src1,
)"
R"(        ulong offset1,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ne00,
)"
R"(        int ne01,
)"
R"(        int ne02,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        int ne10,
)"
R"(        int ne11,
)"
R"(        int ne12,
)"
R"(        ulong nb10,
)"
R"(        ulong nb11,
)"
R"(        ulong nb12,
)"
R"(        ulong nb13,
)"
R"(        int ne0,
)"
R"(        int ne1,
)"
R"(        int r2,
)"
R"(        int r3
)"
R"() {
)"
R"(    src1 = (global char *)((global char *)src1 + offset1);
)"
R"(    dst  = (global float*)((global char *)dst  + offsetd);
)"
R"(
)"
R"(    const int sgs_lid = get_sub_group_local_id();
)"
R"(    const int q_id    = sgs_lid >> 5;       // 0..1
)"
R"(    const int lane_q  = sgs_lid & 31;       // 0..31
)"
R"(
)"
R"(    const int r0_base = get_group_id(0) * N_K_ROWS_GQA_R2_DK256;
)"
R"(    const int im_kv   = get_group_id(2);
)"
R"(
)"
R"(    const int i02 = im_kv % ne02;
)"
R"(    const int i03 = im_kv / ne02;
)"
R"(
)"
R"(    const int q_head_lo = i02 * GQA_RATIO_R2;
)"
R"(
)"
R"(    __local float4 q_loc[GQA_RATIO_R2 * DK_VEC_DK256];
)"
R"(    #pragma unroll
)"
R"(    for (int qh = 0; qh < GQA_RATIO_R2; ++qh) {
)"
R"(        const int qh_idx = q_head_lo + qh;
)"
R"(        global float4 * y4 = (global float4 *)(src1 + qh_idx * nb12 + i03 * nb13);
)"
R"(        q_loc[qh * DK_VEC_DK256 + sgs_lid] = y4[sgs_lid];
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(
)"
R"(    const int pitch_px_row  = (int)(nb01 >> 4);
)"
R"(    const int pitch_px_head = (int)(nb02 >> 4);
)"
R"(    const int pitch_px_n13  = (int)(nb03 >> 4);
)"
R"(
)"
R"(    const int head_px_base = i02 * pitch_px_head + (i03 / r3) * pitch_px_n13;
)"
R"(
)"
R"(    #pragma unroll
)"
R"(    for (int dr = 0; dr < N_K_ROWS_GQA_R2_DK256; ++dr) {
)"
R"(        const int r0 = r0_base + dr;
)"
R"(        const int row_px_base = r0 * pitch_px_row + head_px_base;
)"
R"(
)"
R"(        const int p = lane_q;
)"
R"(        const half8 k8 = as_half8(read_imagef(src0_img, row_px_base + p));
)"
R"(        const int   i0 = 2 * p;
)"
R"(        const float4 qa = q_loc[q_id * DK_VEC_DK256 + i0    ];
)"
R"(        const float4 qb = q_loc[q_id * DK_VEC_DK256 + i0 + 1];
)"
R"(
)"
R"(        float sumf =
)"
R"(              convert_float(k8.s0) * qa.s0
)"
R"(            + convert_float(k8.s1) * qa.s1
)"
R"(            + convert_float(k8.s2) * qa.s2
)"
R"(            + convert_float(k8.s3) * qa.s3
)"
R"(            + convert_float(k8.s4) * qb.s0
)"
R"(            + convert_float(k8.s5) * qb.s1
)"
R"(            + convert_float(k8.s6) * qb.s2
)"
R"(            + convert_float(k8.s7) * qb.s3;
)"
R"(
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 16);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 8);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 4);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 2);
)"
R"(        sumf += sub_group_shuffle_xor(sumf, 1);
)"
R"(
)"
R"(        if (lane_q == 0) {
)"
R"(            const int im_out = i03 * ne12 + (q_head_lo + q_id);
)"
R"(            dst[im_out * ne1 * ne0 + r0] = sumf;
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
