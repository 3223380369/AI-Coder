R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(//------------------------------------------------------------------------------
)"
R"(// softplus
)"
R"(//------------------------------------------------------------------------------
)"
R"(
)"
R"(inline float op_log1p(float x) {
)"
R"(    const float y  = x / (2.0f + x);
)"
R"(    const float y2 = y * y;
)"
R"(    float p = 1.0f / 13.0f;
)"
R"(    p = p * y2 + 1.0f / 11.0f;
)"
R"(    p = p * y2 + 1.0f / 9.0f;
)"
R"(    p = p * y2 + 1.0f / 7.0f;
)"
R"(    p = p * y2 + 1.0f / 5.0f;
)"
R"(    p = p * y2 + 1.0f / 3.0f;
)"
R"(    p = p * y2 + 1.0f;
)"
R"(    const float s = 2.0f * y * p;
)"
R"(    const float l = log(1.0f + x);
)"
R"(    const float r = select(l, s, (x >= -0.5f) & (x <= 1.0f));
)"
R"(    return select(r, x, fabs(x) < 2.5e-38f);
)"
R"(}
)"
R"(
)"
R"(inline float4 op_log1p4(float4 x) {
)"
R"(    const float4 y  = x / ((float4)(2.0f) + x);
)"
R"(    const float4 y2 = y * y;
)"
R"(    float4 p = (float4)(1.0f / 13.0f);
)"
R"(    p = p * y2 + (float4)(1.0f / 11.0f);
)"
R"(    p = p * y2 + (float4)(1.0f / 9.0f);
)"
R"(    p = p * y2 + (float4)(1.0f / 7.0f);
)"
R"(    p = p * y2 + (float4)(1.0f / 5.0f);
)"
R"(    p = p * y2 + (float4)(1.0f / 3.0f);
)"
R"(    p = p * y2 + (float4)(1.0f);
)"
R"(    const float4 s = (float4)(2.0f) * y * p;
)"
R"(    const float4 l = log((float4)(1.0f) + x);
)"
R"(    const float4 r = select(l, s, (x >= (float4)(-0.5f)) & (x <= (float4)(1.0f)));
)"
R"(    return select(r, x, fabs(x) < (float4)(2.5e-38f));
)"
R"(}
)"
R"(
)"
R"(inline float softplus_f32(float x) {
)"
R"(    return select(op_log1p(exp(x)), x, x > 20.0f);
)"
R"(}
)"
R"(
)"
R"(inline float4 softplus_f32_4(float4 x) {
)"
R"(    return select(op_log1p4(exp(x)), x, x > (float4)(20.0f));
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_softplus_f32(
)"
R"(        global const float * src0,
)"
R"(        ulong                offset0,
)"
R"(        global       float * dst,
)"
R"(        ulong                offsetd
)"
R"() {
)"
R"(    src0 = (global float*)((global char*)src0 + offset0);
)"
R"(    dst  = (global float*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    dst[get_global_id(0)] = softplus_f32(src0[get_global_id(0)]);
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_softplus_f32_4(
)"
R"(        global const float4 * src0,
)"
R"(        ulong                 offset0,
)"
R"(        global       float4 * dst,
)"
R"(        ulong                 offsetd
)"
R"() {
)"
R"(    src0 = (global float4*)((global char*)src0 + offset0);
)"
R"(    dst  = (global float4*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    dst[get_global_id(0)] = softplus_f32_4(src0[get_global_id(0)]);
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_softplus_f16(
)"
R"(        global const half * src0,
)"
R"(        ulong               offset0,
)"
R"(        global       half * dst,
)"
R"(        ulong               offsetd
)"
R"() {
)"
R"(    src0 = (global half*)((global char*)src0 + offset0);
)"
R"(    dst  = (global half*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    const float x = convert_float(src0[get_global_id(0)]);
)"
R"(    dst[get_global_id(0)] = convert_half_rte(softplus_f32(x));
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_softplus_f16_4(
)"
R"(        global const half4 * src0,
)"
R"(        ulong                offset0,
)"
R"(        global       half4 * dst,
)"
R"(        ulong                offsetd
)"
R"() {
)"
R"(    src0 = (global half4*)((global char*)src0 + offset0);
)"
R"(    dst  = (global half4*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    const float4 x = convert_float4(src0[get_global_id(0)]);
)"
R"(    dst[get_global_id(0)] = convert_half4_rte(softplus_f32_4(x));
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_softplus_f32_nc(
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
R"(        *y = softplus_f32(*x);
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(kernel void kernel_softplus_f16_nc(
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
R"(        global const half * hx = (global const half *)(src0 + i3*nb03 + i2*nb02 + i1*nb01 + i0*nb00);
)"
R"(        global       half * hy = (global       half *)(dst  + i3*nb3  + i2*nb2  + i1*nb1  + i0*nb0);
)"
R"(
)"
R"(        const float x = convert_float(*hx);
)"
R"(        *hy = convert_half_rte(softplus_f32(x));
)"
R"(    }
)"
R"(}
)"
