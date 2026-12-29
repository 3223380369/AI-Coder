R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(inline float xielu(float x, float alpha_n, float alpha_p, float beta, float eps) {
)"
R"(    return x > 0.0f ? alpha_p*x*x + beta*x : (expm1(fmin(x, eps)) - x)*alpha_n + beta*x;
)"
R"(}
)"
R"(
)"
R"(#define XIELU_KERNEL(NAME, TYPE)                                                      \
)"
R"(kernel void kernel_xielu_##NAME(                                                      \
)"
R"(        global const char * src0, ulong offset0,                                      \
)"
R"(        global       char * dst,  ulong offsetd,                                      \
)"
R"(        int ne00, ulong nb00, ulong nb01, ulong nb02, ulong nb03,                     \
)"
R"(        ulong nb0, ulong nb1, ulong nb2, ulong nb3,                                   \
)"
R"(        float alpha_n, float alpha_p, float beta, float eps) {                        \
)"
R"(    const size_t i3 = get_group_id(2);                                                \
)"
R"(    const size_t i2 = get_group_id(1);                                                \
)"
R"(    const size_t i1 = get_group_id(0);                                                \
)"
R"(    src0 += offset0 + i3*nb03 + i2*nb02 + i1*nb01;                                    \
)"
R"(    dst  += offsetd + i3*nb3  + i2*nb2  + i1*nb1;                                     \
)"
R"(    for (size_t i0 = get_local_id(0); i0 < (size_t) ne00; i0 += get_local_size(0)) {  \
)"
R"(        const float x = *(global const TYPE *)(src0 + i0*nb00);                       \
)"
R"(        *(global TYPE *)(dst + i0*nb0) = xielu(x, alpha_n, alpha_p, beta, eps);       \
)"
R"(    }                                                                                 \
)"
R"(}
)"
R"(
)"
R"(XIELU_KERNEL(f32, float)
)"
R"(XIELU_KERNEL(f16, half)
)"
