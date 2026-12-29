R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(kernel void kernel_scale_f32(
)"
R"(        global const float * src0,
)"
R"(        ulong                offset0,
)"
R"(        global       float * dst,
)"
R"(        ulong                offsetd,
)"
R"(        float                scale,
)"
R"(        float                bias
)"
R"() {
)"
R"(    src0 = (global const float *)((global const char *)src0 + offset0);
)"
R"(    dst  = (global       float *)((global       char *)dst  + offsetd);
)"
R"(    const size_t i = get_global_id(0);
)"
R"(    dst[i] = src0[i] * scale + bias;
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_scale_f32_4(
)"
R"(        global const float4 * src0,
)"
R"(        ulong                 offset0,
)"
R"(        global       float4 * dst,
)"
R"(        ulong                 offsetd,
)"
R"(        float                 scale,
)"
R"(        float                 bias
)"
R"() {
)"
R"(    src0 = (global const float4 *)((global const char *)src0 + offset0);
)"
R"(    dst  = (global       float4 *)((global       char *)dst  + offsetd);
)"
R"(    const size_t i = get_global_id(0);
)"
R"(    dst[i] = src0[i] * scale + bias;
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_scale_f16(
)"
R"(        global const half * src0,
)"
R"(        ulong               offset0,
)"
R"(        global       half * dst,
)"
R"(        ulong               offsetd,
)"
R"(        float               scale,
)"
R"(        float               bias
)"
R"() {
)"
R"(    src0 = (global const half *)((global const char *)src0 + offset0);
)"
R"(    dst  = (global       half *)((global       char *)dst  + offsetd);
)"
R"(    const size_t i = get_global_id(0);
)"
R"(    dst[i] = convert_half(convert_float(src0[i]) * scale + bias);
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_scale_f16_4(
)"
R"(        global const half4 * src0,
)"
R"(        ulong                offset0,
)"
R"(        global       half4 * dst,
)"
R"(        ulong                offsetd,
)"
R"(        float                scale,
)"
R"(        float                bias
)"
R"() {
)"
R"(    src0 = (global const half4 *)((global const char *)src0 + offset0);
)"
R"(    dst  = (global       half4 *)((global       char *)dst  + offsetd);
)"
R"(    const size_t i = get_global_id(0);
)"
R"(    dst[i] = convert_half4(convert_float4(src0[i]) * scale + bias);
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_scale_f32_nc(
)"
R"(        global const char * src0,
)"
R"(        ulong               offset0,
)"
R"(        global       char * dst,
)"
R"(        ulong               offsetd,
)"
R"(        float               scale,
)"
R"(        float               bias,
)"
R"(        ulong ne00,
)"
R"(        ulong nb00, ulong nb01, ulong nb02, ulong nb03,
)"
R"(        ulong nb0,  ulong nb1,  ulong nb2,  ulong nb3
)"
R"() {
)"
R"(    const size_t i1 = get_group_id(0);
)"
R"(    const size_t i2 = get_group_id(1);
)"
R"(    const size_t i3 = get_group_id(2);
)"
R"(    src0 += offset0 + i1*nb01 + i2*nb02 + i3*nb03;
)"
R"(    dst  += offsetd + i1*nb1  + i2*nb2  + i3*nb3;
)"
R"(
)"
R"(    for (size_t i0 = get_local_id(0); i0 < ne00; i0 += get_local_size(0)) {
)"
R"(        global const float * x = (global const float *)(src0 + i0*nb00);
)"
R"(        global       float * y = (global       float *)(dst  + i0*nb0);
)"
R"(        *y = *x * scale + bias;
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_scale_f16_nc(
)"
R"(        global const char * src0,
)"
R"(        ulong               offset0,
)"
R"(        global       char * dst,
)"
R"(        ulong               offsetd,
)"
R"(        float               scale,
)"
R"(        float               bias,
)"
R"(        ulong ne00,
)"
R"(        ulong nb00, ulong nb01, ulong nb02, ulong nb03,
)"
R"(        ulong nb0,  ulong nb1,  ulong nb2,  ulong nb3
)"
R"() {
)"
R"(    const size_t i1 = get_group_id(0);
)"
R"(    const size_t i2 = get_group_id(1);
)"
R"(    const size_t i3 = get_group_id(2);
)"
R"(    src0 += offset0 + i1*nb01 + i2*nb02 + i3*nb03;
)"
R"(    dst  += offsetd + i1*nb1  + i2*nb2  + i3*nb3;
)"
R"(
)"
R"(    for (size_t i0 = get_local_id(0); i0 < ne00; i0 += get_local_size(0)) {
)"
R"(        global const half * x = (global const half *)(src0 + i0*nb00);
)"
R"(        global       half * y = (global       half *)(dst  + i0*nb0);
)"
R"(        *y = convert_half(convert_float(*x) * scale + bias);
)"
R"(    }
)"
R"(}
)"
