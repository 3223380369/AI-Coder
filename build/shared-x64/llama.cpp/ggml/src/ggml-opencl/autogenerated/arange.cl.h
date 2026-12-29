R"(__kernel void kernel_arange_f32(
)"
R"(        __global float * dst,
)"
R"(        ulong offsetd,
)"
R"(        int n,
)"
R"(        float start,
)"
R"(        float step
)"
R"() {
)"
R"(    dst = (global float*)((global char*)dst + offsetd);
)"
R"(
)"
R"(    const int i = get_global_id(0);
)"
R"(    if (i < n) {
)"
R"(        dst[i] = start + step * i;
)"
R"(    }
)"
R"(}
)"
