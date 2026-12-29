R"(#pragma OPENCL EXTENSION cl_khr_fp16 : enable
)"
R"(
)"
R"(#define QK4_0 32
)"
R"(
)"
R"(kernel void kernel_moe_reorder_b(
)"
R"(    global float4 * src,
)"
R"(    global uint * router,
)"
R"(    global float4 * dst,
)"
R"(    global int * total_tiles,
)"
R"(    uint K,
)"
R"(    ushort map_ratio,
)"
R"(    uint tile_size
)"
R"() {
)"
R"(    uint k_4 = get_global_id(0);
)"
R"(    uint post_router_idx = get_global_id(1);
)"
R"(
)"
R"(    if ((k_4 >= (K / 4)) || (post_router_idx >= total_tiles[0] * tile_size)) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    uint router_idx = router[post_router_idx];
)"
R"(
)"
R"(    // Padded slots need not be written at all. The MoE GEMMs accumulate per output
)"
R"(    // column and scatter only the real columns, so whatever sits in a padded slot
)"
R"(    // never reaches dst
)"
R"(    if (router_idx == 0xFFFFFFFF) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    uint activation_idx = router_idx / map_ratio;
)"
R"(    dst[post_router_idx * K / 4 + k_4] = src[activation_idx * K / 4 + k_4];
)"
R"(}
)"
R"(
)"
R"(// f16 variant for kernel_gemm_moe_mxfp4_f32_ns_coopmat, same arguments, one work-item per 8 k.
)"
R"(// The k order in each group of 8 is 0 4 1 5 2 6 3 7, the order of the coopmat mxfp4 dequant.
)"
R"(kernel void kernel_moe_reorder_b_f16(
)"
R"(    global float4 * src,
)"
R"(    global uint * router,
)"
R"(    global half * dst,
)"
R"(    global int * total_tiles,
)"
R"(    uint K,
)"
R"(    ushort map_ratio,
)"
R"(    uint tile_size
)"
R"() {
)"
R"(    uint k_8 = get_global_id(0);
)"
R"(    uint post_router_idx = get_global_id(1);
)"
R"(
)"
R"(    if ((k_8 >= (K / 8)) || (post_router_idx >= total_tiles[0] * tile_size)) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    // padded slots only affect their own (not stored) columns of C
)"
R"(    uint router_idx = router[post_router_idx];
)"
R"(    if (router_idx == 0xFFFFFFFF) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    uint activation_idx = router_idx / map_ratio;
)"
R"(    float4 a = src[activation_idx * K / 4 + k_8 * 2];
)"
R"(    float4 b = src[activation_idx * K / 4 + k_8 * 2 + 1];
)"
R"(    vstore8(convert_half8((float8)(a.x, b.x, a.y, b.y, a.z, b.z, a.w, b.w)), 0, dst + (ulong)post_router_idx * K + k_8 * 8);
)"
R"(}
)"
