R"(#if HC_VEC == 4
)"
R"(typedef float4 hc_float;
)"
R"(#define HC_LOAD(p) vload4(0, (global const float *) (p))
)"
R"(#define HC_STORE(v, p) vstore4(v, 0, (global float *) (p))
)"
R"(#else
)"
R"(typedef float hc_float;
)"
R"(#define HC_LOAD(p) (*(global const float *) (p))
)"
R"(#define HC_STORE(v, p) (*(global float *) (p) = (v))
)"
R"(#endif
)"
R"(
)"
R"(#if HC_VEC == 1
)"
R"(kernel void kernel_dsv4_hc_pre(
)"
R"(        global const char * x,
)"
R"(        ulong offset_x,
)"
R"(        ulong nbx0,
)"
R"(        ulong nbx1,
)"
R"(        ulong nbx2,
)"
R"(        global const char * weights,
)"
R"(        ulong offset_w,
)"
R"(        ulong nbw0,
)"
R"(        ulong nbw1,
)"
R"(        ulong nbw2,
)"
R"(        global char * dst,
)"
R"(        ulong offset_dst,
)"
R"(        long n_embd,
)"
R"(        long n_hc,
)"
R"(        float scale,
)"
R"(        int gated
)"
R"() {
)"
R"(    const size_t i = get_global_id(0);
)"
R"(    const size_t t = get_global_id(1);
)"
R"(    if (i >= n_embd) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    x += offset_x + i*nbx0 + t*nbx2;
)"
R"(    weights += offset_w + (gated ? i*nbw0 + t*nbw2 : t*nbw1);
)"
R"(
)"
R"(    float sum = 0.0f;
)"
R"(    for (long h = 0; h < n_hc; ++h) {
)"
R"(        const float xv = *(global const float *) (x + h*nbx1);
)"
R"(        float wv = *(global const float *) (weights + h*(gated ? nbw1 : nbw0));
)"
R"(        if (gated) {
)"
R"(            wv = 1.0f / (1.0f + exp(-wv));
)"
R"(        }
)"
R"(        sum += xv * wv;
)"
R"(    }
)"
R"(    ((global float *) (dst + offset_dst))[i + t*n_embd] = scale * sum;
)"
R"(}
)"
R"(#endif
)"
R"(
)"
R"(kernel void kernel_dsv4_hc_post(
)"
R"(        global const char * x,
)"
R"(        ulong offset_x,
)"
R"(        ulong nbx0,
)"
R"(        ulong nbx1,
)"
R"(        ulong nbx2,
)"
R"(        global const char * residual,
)"
R"(        ulong offset_r,
)"
R"(        ulong nbr0,
)"
R"(        ulong nbr1,
)"
R"(        ulong nbr2,
)"
R"(        global const char * post,
)"
R"(        ulong offset_p,
)"
R"(        ulong nbp0,
)"
R"(        ulong nbp1,
)"
R"(        ulong nbp2,
)"
R"(        global const char * comb,
)"
R"(        ulong offset_c,
)"
R"(        ulong nbc0,
)"
R"(        ulong nbc1,
)"
R"(        ulong nbc2,
)"
R"(        global char * dst,
)"
R"(        ulong offset_dst,
)"
R"(        long n_embd,
)"
R"(        long n_hc
)"
R"() {
)"
R"(    const size_t i = get_global_id(0) * HC_VEC;
)"
R"(    const size_t h = get_global_id(1);
)"
R"(    const size_t t = get_global_id(2);
)"
R"(    if (i >= n_embd) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    const hc_float xv = HC_LOAD(x + offset_x + i*nbx0 + t*nbx1);
)"
R"(    const float pv = *(global const float *) (post + offset_p + h*nbp0 + t*nbp1);
)"
R"(    residual += offset_r + i*nbr0 + t*nbr2;
)"
R"(
)"
R"(    hc_float sum = xv * pv;
)"
R"(    if (comb) {
)"
R"(        comb += offset_c + h*nbc0 + t*nbc2;
)"
R"(        for (long s = 0; s < n_hc; ++s) {
)"
R"(            const hc_float rv = HC_LOAD(residual + s*nbr1);
)"
R"(            const float cv = *(global const float *) (comb + s*nbc1);
)"
R"(            sum += rv * cv;
)"
R"(        }
)"
R"(    } else {
)"
R"(        sum += HC_LOAD(residual + h*nbr1);
)"
R"(    }
)"
R"(    HC_STORE(sum, dst + offset_dst + (i + (h + t*n_hc)*n_embd)*sizeof(float));
)"
R"(}
)"
