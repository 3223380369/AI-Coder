R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(#ifdef cl_qcom_reqd_sub_group_size
)"
R"(#pragma OPENCL EXTENSION cl_khr_subgroups : enable
)"
R"(#pragma OPENCL EXTENSION cl_qcom_reqd_sub_group_size : enable
)"
R"(__attribute__((qcom_reqd_sub_group_size("half")))
)"
R"(#endif
)"
R"(kernel void kernel_mul_mv_id_f32_f32(
)"
R"(        global const char * src0,
)"
R"(        ulong offset0,
)"
R"(        global const char * src1,
)"
R"(        ulong offset1,
)"
R"(        global const char * ids,
)"
R"(        ulong offset2,
)"
R"(        global char * dst,
)"
R"(        ulong offsetd,
)"
R"(        int ncols,
)"
R"(        int ne11,
)"
R"(        int src0_f16,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb11,
)"
R"(        ulong nb12,
)"
R"(        ulong nb20,
)"
R"(        ulong nb21,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        int nrows) {
)"
R"(    const int row = get_group_id(0)*4;
)"
R"(    const int slot = get_group_id(1);
)"
R"(    const int token = get_group_id(2);
)"
R"(    const int tid = get_local_id(0);
)"
R"(    const int expert = *(global const int *) (ids + offset2 + slot*nb20 + token*nb21);
)"
R"(    dst += offsetd + slot*nb1 + token*nb2;
)"
R"(    if (expert == -1) {
)"
R"(        if (tid == 0) {
)"
R"(            for (int r = 0; r < 4 && row + r < nrows; ++r) {
)"
R"(                ((global float *) dst)[row + r] = 0.0f;
)"
R"(            }
)"
R"(        }
)"
R"(        return;
)"
R"(    }
)"
R"(    src0 += offset0 + row*nb01 + expert*nb02;
)"
R"(    src1 += offset1 + (slot % ne11)*nb11 + token*nb12;
)"
R"(    float sum[4] = {0.0f, 0.0f, 0.0f, 0.0f};
)"
R"(    for (int i = tid*4; i + 3 < ncols; i += 64*4) {
)"
R"(        const float4 b = vload4(0, (global const float *) src1 + i);
)"
R"(        for (int r = 0; r < 4 && row + r < nrows; ++r) {
)"
R"(            global const char * arow = src0 + r*nb01;
)"
R"(            const float4 a = src0_f16 ? convert_float4(vload4(0, (global const half *) arow + i)) : vload4(0, (global const float *) arow + i);
)"
R"(            sum[r] += dot(a, b);
)"
R"(        }
)"
R"(    }
)"
R"(    for (int i = ncols/4*4 + tid; i < ncols; i += 64) {
)"
R"(        const float b = ((global const float *) src1)[i];
)"
R"(        for (int r = 0; r < 4 && row + r < nrows; ++r) {
)"
R"(            global const char * arow = src0 + r*nb01;
)"
R"(            const float a = src0_f16 ? (float) ((global const half *) arow)[i] : ((global const float *) arow)[i];
)"
R"(            sum[r] = mad(a, b, sum[r]);
)"
R"(        }
)"
R"(    }
)"
R"(#ifdef cl_qcom_reqd_sub_group_size
)"
R"(    for (int r = 0; r < 4; ++r) {
)"
R"(        sum[r] = sub_group_reduce_add(sum[r]);
)"
R"(    }
)"
R"(#else
)"
R"(    local float sums[4][64];
)"
R"(    for (int r = 0; r < 4; ++r) {
)"
R"(        sums[r][tid] = sum[r];
)"
R"(    }
)"
R"(    barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    for (int stride = 32; stride > 0; stride /= 2) {
)"
R"(        for (int r = 0; r < 4; ++r) {
)"
R"(            if (tid < stride) {
)"
R"(                sums[r][tid] += sums[r][tid + stride];
)"
R"(            }
)"
R"(        }
)"
R"(        barrier(CLK_LOCAL_MEM_FENCE);
)"
R"(    }
)"
R"(    for (int r = 0; r < 4; ++r) {
)"
R"(        sum[r] = sums[r][0];
)"
R"(    }
)"
R"(#endif
)"
R"(    if (tid == 0) {
)"
R"(        for (int r = 0; r < 4 && row + r < nrows; ++r) {
)"
R"(            ((global float *) dst)[row + r] = sum[r];
)"
R"(        }
)"
R"(    }
)"
R"(}
)"
