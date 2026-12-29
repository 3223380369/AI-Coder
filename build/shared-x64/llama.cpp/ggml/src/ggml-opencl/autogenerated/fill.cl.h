R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(//------------------------------------------------------------------------------
)"
R"(// fill
)"
R"(//------------------------------------------------------------------------------
)"
R"(__kernel void kernel_fill_f32(
)"
R"(        __global float *dst,
)"
R"(        ulong offsetd,
)"
R"(        float v,
)"
R"(        ulong n
)"
R"() {
)"
R"(    dst = (global float*)((global char*)dst + offsetd);
)"
R"(    if(get_global_id(0) < n){
)"
R"(        dst[get_global_id(0)] = v;
)"
R"(    }
)"
R"(}
)"
R"(
)"
R"(__kernel void kernel_fill_f16(
)"
R"(        __global half * dst,
)"
R"(        ulong offsetd,
)"
R"(        float v,
)"
R"(        ulong n
)"
R"() {
)"
R"(    dst = (__global half *) ((__global char *) dst + offsetd);
)"
R"(    const size_t i = get_global_id(0);
)"
R"(    if (i < n) {
)"
R"(        vstore_half_rte(v, i, dst);
)"
R"(    }
)"
R"(}
)"
