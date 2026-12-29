R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(//------------------------------------------------------------------------------
)"
R"(// silu
)"
R"(//------------------------------------------------------------------------------
)"
R"(kernel void kernel_silu(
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
R"(    float x = src0[get_global_id(0)];
)"
R"(    dst[get_global_id(0)] = x / (1.0f + exp(-x));
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_silu_4(
)"
R"(        global float4 * src0,
)"
R"(        ulong offset0,
)"
R"(        global float4 * dst,
)"
R"(        ulong offsetd
)"
R"() {
)"
R"(    src0 = (global float4*)((global char*)src0 + offset0);
)"
R"(    dst = (global float4*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    float4 x = src0[get_global_id(0)];
)"
R"(    dst[get_global_id(0)] = x / (1.0f + exp(-x));
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_silu_nc(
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
R"(        *y = *x / (1.0f + exp(-*x));
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_silu_f16(
)"
R"(        global half * src0,
)"
R"(        ulong offset0,
)"
R"(        global half * dst,
)"
R"(        ulong offsetd
)"
R"() {
)"
R"(    src0 = (global half*)((global char*)src0 + offset0);
)"
R"(    dst = (global half*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    float x = src0[get_global_id(0)];
)"
R"(    dst[get_global_id(0)] = x / (1.0f + exp(-x));
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_silu_f16_4(
)"
R"(        global half4 * src0,
)"
R"(        ulong offset0,
)"
R"(        global half4 * dst,
)"
R"(        ulong offsetd
)"
R"() {
)"
R"(    src0 = (global half4*)((global char*)src0 + offset0);
)"
R"(    dst = (global half4*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    float4 x = convert_float4(src0[get_global_id(0)]);
)"
R"(    dst[get_global_id(0)] = convert_half4(x / (1.0f + exp(-x)));
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_silu_f16_nc(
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
R"(        float x = *(global const half *)(src0 + i3*nb03 + i2*nb02 + i1*nb01 + i0*nb00);
)"
R"(
)"
R"(        *(global half *)(dst + i3*nb3 + i2*nb2 + i1*nb1 + i0*nb0) = x / (1.0f + exp(-x));
)"
R"(    }
)"
R"(}
)"
