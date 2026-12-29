R"(kernel void kernel_moe_zero_dst(
)"
R"(    global const char * ids,
)"
R"(    ulong offset_ids,
)"
R"(    ulong nb_ids1,
)"
R"(    global char * dst,
)"
R"(    ulong offset_dst,
)"
R"(    ulong nb1,
)"
R"(    ulong nb2,
)"
R"(    int ne0
)"
R"() {
)"
R"(    const size_t i1 = get_group_id(0);
)"
R"(    const size_t i2 = get_group_id(1);
)"
R"(    const int expert = *((global const int *)(ids + offset_ids + i1*sizeof(int) + i2*nb_ids1));
)"
R"(    if (expert != -1) {
)"
R"(        return;
)"
R"(    }
)"
R"(
)"
R"(    global float * row = (global float *)(dst + offset_dst + i1*nb1 + i2*nb2);
)"
R"(    for (size_t i0 = get_local_id(2); i0 < (size_t)ne0; i0 += get_local_size(2)) {
)"
R"(        row[i0] = 0.0f;
)"
R"(    }
)"
R"(}
)"
