R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(//------------------------------------------------------------------------------
)"
R"(// sigmoid
)"
R"(//------------------------------------------------------------------------------
)"
R"(
)"
R"(kernel void kernel_sigmoid_f32(
)"
R"(        global float * src0,
)"
R"(        ulong offset0,
)"
R"(        global float * dst,
)"
R"(        ulong offsetd
)"
R"() {
)"
R"(    src0 = (global float*)((global char*)src0 + offset0);
)"
R"(    dst = (global float*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    dst[get_global_id(0)] = 1.0f / (1.0f + exp(-src0[get_global_id(0)]));
)"
R"(}
)"
R"(
)"
R"(inline half sigmoid_f16(half x, int is_bf16) {
)"
R"(    float y = 1.0f / (1.0f + exp(-(float)x));
)"
R"(    if (is_bf16) {
)"
R"(        // Round before F16 storage to avoid double rounding on BF16 readback.
)"
R"(        uint bits = as_uint(y);
)"
R"(        bits += 0x7fffu + ((bits >> 16) & 1u);
)"
R"(        y = as_float(bits & 0xffff0000u);
)"
R"(    }
)"
R"(    return y;
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_sigmoid_f16(
)"
R"(        global half * src0,
)"
R"(        ulong offset0,
)"
R"(        global half * dst,
)"
R"(        ulong offsetd,
)"
R"(        int is_bf16
)"
R"() {
)"
R"(    src0 = (global half*)((global char*)src0 + offset0);
)"
R"(    dst = (global half*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    dst[get_global_id(0)] = sigmoid_f16(src0[get_global_id(0)], is_bf16);
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_sigmoid_f32_nc(
)"
R"(        global const char * src0,
)"
R"(        ulong               offset0,
)"
R"(        global       char * dst,
)"
R"(        ulong               offsetd,
)"
R"(        int   ne00,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3
)"
R"() {
)"
R"(    src0 = src0 + offset0;
)"
R"(    dst  = dst + offsetd;
)"
R"(
)"
R"(    const int i3 = get_group_id(2);
)"
R"(    const int i2 = get_group_id(1);
)"
R"(    const int i1 = get_group_id(0);
)"
R"(
)"
R"(    for (int i0 = get_local_id(0); i0 < ne00; i0 += get_local_size(0)) {
)"
R"(        global const float * x = (global const float *)(src0 + i3*nb03 + i2*nb02 + i1*nb01 + i0*nb00);
)"
R"(        global       float * y = (global       float *)(dst  + i3*nb3  + i2*nb2  + i1*nb1  + i0*nb0);
)"
R"(
)"
R"(        *y = 1.0f / (1.0f + exp(-*x));
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_sigmoid_f16_nc(
)"
R"(        global const char * src0,
)"
R"(        ulong               offset0,
)"
R"(        global       char * dst,
)"
R"(        ulong               offsetd,
)"
R"(        int   ne00,
)"
R"(        ulong nb00,
)"
R"(        ulong nb01,
)"
R"(        ulong nb02,
)"
R"(        ulong nb03,
)"
R"(        ulong nb0,
)"
R"(        ulong nb1,
)"
R"(        ulong nb2,
)"
R"(        ulong nb3,
)"
R"(        int is_bf16
)"
R"() {
)"
R"(    src0 = src0 + offset0;
)"
R"(    dst  = dst + offsetd;
)"
R"(
)"
R"(    const int i3 = get_group_id(2);
)"
R"(    const int i2 = get_group_id(1);
)"
R"(    const int i1 = get_group_id(0);
)"
R"(
)"
R"(    for (int i0 = get_local_id(0); i0 < ne00; i0 += get_local_size(0)) {
)"
R"(        global const half * x = (global const half *)(src0 + i3*nb03 + i2*nb02 + i1*nb01 + i0*nb00);
)"
R"(        global       half * y = (global       half *)(dst  + i3*nb3  + i2*nb2  + i1*nb1  + i0*nb0);
)"
R"(
)"
R"(        *y = sigmoid_f16(*x, is_bf16);
)"
R"(    }
)"
R"(}
)"
