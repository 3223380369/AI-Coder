#ifndef __SD_EXAMPLES_SERVER_DGL_TEMPLATES_BUILTIN_H__
#define __SD_EXAMPLES_SERVER_DGL_TEMPLATES_BUILTIN_H__

#include <array>
#include <string_view>

struct BuiltinDglTemplate {
    std::string_view id;
    std::string_view source;
};

static constexpr auto k_builtin_dgl_templates = [] {
    // The sv suffix avoids scanning every template for its length during constant evaluation.
    using namespace std::string_view_literals;
    return std::array<BuiltinDglTemplate, 139>{{
        {"adetailer/adetailer-existing-image.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/adetailer.md — Repair an existing image

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/model.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"text","label":"Detector"}
    model_path = "models/detectors/face_yolov8n.safetensors"

    # @input {"type":"image","label":"Input image"}
    input_path = "input/input.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/adetailer-existing-image_%05d.png"

    # @input {"type":"textarea","label":"Detail prompt"}
    detail_prompt = "detailed portrait photo"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "deformed face"

    # @input {"type":"integer","label":"Seed"}
    seed = 42

    settings = {
        size = [512, 512],
        steps = 24,
        strength = 0.4,
        cfg_scale = 6.0,
        method = "dpm++2m",
        scheduler = "karras",
        mask_blur = 4
    }
}

fn latent_mask(mask, like) {
    shape = tensor::shape(like)
    w = shape[0]
    h = shape[1]
    batch = shape[3]
    resized = tensor::interpolate(image::to_f32(mask), size = [w, h], mode = "nearest")
    return tensor::broadcast_to(resized, [w, h, 1, batch])
}

fn slice_sigmas_by_strength(sigmas, strength) {
    steps = tensor::numel(sigmas) - 1
    retained = math::floor(steps * strength)
    return sigmas[steps - retained:]
}

fn dilate(mask) {
    return tensor::max_pool2d(mask, kernel = [4, 4], axes = [1, 2], padding_before = [2, 2], padding_after = [1, 1], pad_value = 0)
}

fn inpaint_patch(image, mask, unet, text, vae, prompt, negative_prompt, seed, settings) {
    pixels = image::to_f32(image)
    encode_rng = make_rng("cuda", seed = seed)
    base = vae_to_unet_latents(vae, vae_encode(vae, pixels, rng = encode_rng))
    latent_region = latent_mask(mask, like = base)
    rng = make_rng("cuda", seed = seed)
    pos = predictor(unet, encode_prompt(text, prompt), prediction = "eps")
    neg = predictor(unet, encode_prompt(text, negative_prompt), prediction = "eps")
    guided = cfg(pos, neg, scale = settings.cfg_scale)
    sigmas = slice_sigmas_by_strength(make_sigmas(guided, latent = base, scheduler = settings.scheduler, steps = settings.steps), strength = settings.strength)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    denoise_mask = tensor::max_pool2d(latent_region, kernel = [3, 3], padding_before = [1, 1])
    latent = sample(start, sigmas, predict = guided, method = settings.method, base = base, denoise_mask = denoise_mask, rng = rng)
    return vae_decode(vae, unet_to_vae_latents(vae, latent))
}

fn paste_region(canvas, patch, feather, origin, extent) {
    background = tensor::crop(canvas, axes = [1, 2], start = origin, size = extent)
    foreground = tensor::interpolate(patch, size = extent, axes = [1, 2], mode = "bilinear")
    mask = tensor::crop(feather, axes = [1, 2], start = origin, size = extent)
    weight = tensor::affine(tensor::cast(mask, "f32"), scale = 0.00392156862745098)
    blended = tensor::lerp(background, foreground, weight)
    y = origin[1]
    rows = tensor::crop(canvas, axes = [2], start = [y], size = [extent[1]])
    band = tensor::replace_slice(rows, blended, axis = 1, start = origin[0])
    return tensor::replace_slice(canvas, band, axis = 2, start = y)
}

fn refine_region(canvas, region, unet, text, vae, prompt, negative_prompt, seed, settings) {
    origin = region.box[:2]
    extent = region.box[2:4]
    channels = tensor::shape(canvas)[0]
    last = channels - 1
    rgb = tensor::index_select(canvas, axis = 0, indices = [0, math::min(1, last), math::min(2, last)])
    image_crop = tensor::crop(rgb, axes = [1, 2], start = origin, size = extent)
    mask_crop = tensor::crop(region.mask, axes = [1, 2], start = origin, size = extent)
    image = tensor::interpolate(image_crop, size = settings.size, axes = [1, 2], mode = "bilinear")
    mask = tensor::interpolate(mask_crop, size = settings.size, axes = [1, 2], mode = "nearest_exact")
    region_seed = seed + region.index
    patch = inpaint_patch(image, mask, unet, text, vae, prompt, negative_prompt, region_seed, settings)
    radius = math::ceil(settings.mask_blur * 2.5)
    feather = tensor::gaussian_blur(region.mask, sigma = settings.mask_blur, radius = radius, axes = [1, 2])
    refined = paste_region(rgb, patch, feather, origin, extent)
    alpha = canvas[math::min(3, channels):]
    return tensor::concat([refined, alpha], axis = 0)
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(weights)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights)
    detector = load_detector(model_path)
    image = image::load(input_path)
    detections = detections::detect(detector, image, confidence = 0.3)
    selected = detections::filter(image, detections, top_k = 4)
    masks = map(detections::box_masks(image, selected), process = dilate)
    regions = regions::plan_mask_crops(masks, aspect = settings.size, padding = 32)
    refined = fold(regions, image, process = refine_region, unet = unet, text = text, vae = vae,
                   prompt = detail_prompt, negative_prompt = negative_prompt, seed = seed, settings = settings)
    saved_path = image::save(output_path, refined)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"adetailer/adetailer-generated-image.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/adetailer.md — Repair generated images

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/model.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"text","label":"Detector"}
    model_path = "models/detectors/face_yolov8n.safetensors"

    # @output {"label":"Output image"}
    output_path = "output/adetailer-generated-image_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "portrait photo"
    # @input {"type":"textarea","label":"Detail prompt"}
    detail_prompt = "portrait photo, detailed face"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42

    settings = {
        size = [512, 512],
        steps = 20,
        strength = 0.4,
        cfg_scale = 7.0,
        method = "euler_a",
        scheduler = "karras",
        mask_blur = 4
    }
}

fn latent_mask(mask, like) {
    shape = tensor::shape(like)
    w = shape[0]
    h = shape[1]
    batch = shape[3]
    resized = tensor::interpolate(image::to_f32(mask), size = [w, h], mode = "nearest")
    return tensor::broadcast_to(resized, [w, h, 1, batch])
}

fn slice_sigmas_by_strength(sigmas, strength) {
    steps = tensor::numel(sigmas) - 1
    retained = math::floor(steps * strength)
    return sigmas[steps - retained:]
}

fn dilate(mask) {
    return tensor::max_pool2d(mask, kernel = [4, 4], axes = [1, 2], padding_before = [2, 2], padding_after = [1, 1], pad_value = 0)
}

fn inpaint_patch(image, mask, unet, text, vae, prompt, negative_prompt, seed, settings) {
    pixels = image::to_f32(image)
    encode_rng = make_rng("cuda", seed = seed)
    base = vae_to_unet_latents(vae, vae_encode(vae, pixels, rng = encode_rng))
    latent_region = latent_mask(mask, like = base)
    rng = make_rng("cuda", seed = seed)
    pos = predictor(unet, encode_prompt(text, prompt), prediction = "eps")
    neg = predictor(unet, encode_prompt(text, negative_prompt), prediction = "eps")
    guided = cfg(pos, neg, scale = settings.cfg_scale)
    sigmas = slice_sigmas_by_strength(make_sigmas(guided, latent = base, scheduler = settings.scheduler, steps = settings.steps), strength = settings.strength)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    denoise_mask = tensor::max_pool2d(latent_region, kernel = [3, 3], padding_before = [1, 1])
    latent = sample(start, sigmas, predict = guided, method = settings.method, base = base, denoise_mask = denoise_mask, rng = rng)
    return vae_decode(vae, unet_to_vae_latents(vae, latent))
}

fn paste_region(canvas, patch, feather, origin, extent) {
    background = tensor::crop(canvas, axes = [1, 2], start = origin, size = extent)
    foreground = tensor::interpolate(patch, size = extent, axes = [1, 2], mode = "bilinear")
    mask = tensor::crop(feather, axes = [1, 2], start = origin, size = extent)
    weight = tensor::affine(tensor::cast(mask, "f32"), scale = 0.00392156862745098)
    blended = tensor::lerp(background, foreground, weight)
    y = origin[1]
    rows = tensor::crop(canvas, axes = [2], start = [y], size = [extent[1]])
    band = tensor::replace_slice(rows, blended, axis = 1, start = origin[0])
    return tensor::replace_slice(canvas, band, axis = 2, start = y)
}

fn refine_region(canvas, region, unet, text, vae, prompt, negative_prompt, seed, settings) {
    origin = region.box[:2]
    extent = region.box[2:4]
    channels = tensor::shape(canvas)[0]
    last = channels - 1
    rgb = tensor::index_select(canvas, axis = 0, indices = [0, math::min(1, last), math::min(2, last)])
    image_crop = tensor::crop(rgb, axes = [1, 2], start = origin, size = extent)
    mask_crop = tensor::crop(region.mask, axes = [1, 2], start = origin, size = extent)
    image = tensor::interpolate(image_crop, size = settings.size, axes = [1, 2], mode = "bilinear")
    mask = tensor::interpolate(mask_crop, size = settings.size, axes = [1, 2], mode = "nearest_exact")
    region_seed = seed + region.index
    patch = inpaint_patch(image, mask, unet, text, vae, prompt, negative_prompt, region_seed, settings)
    radius = math::ceil(settings.mask_blur * 2.5)
    feather = tensor::gaussian_blur(region.mask, sigma = settings.mask_blur, radius = radius, axes = [1, 2])
    refined = paste_region(rgb, patch, feather, origin, extent)
    alpha = canvas[math::min(3, channels):]
    return tensor::concat([refined, alpha], axis = 0)
}

fn generate_canvas(unet, text, vae, prompt, negative_prompt, seed) {
    width = 512
    height = 512
    scheduler = "discrete"
    steps = 20
    cfg_scale = 7
    method = "euler_a"

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    rng = make_rng("cuda", seed = seed)
    pos = encode_prompt(text, prompt)
    neg = encode_prompt(text, negative_prompt)
    positive_predictor = predictor(unet, pos, prediction = "eps")
    negative_predictor = predictor(unet, neg, prediction = "eps")
    guided = cfg(positive_predictor, negative_predictor, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    return vae_decode(vae, unet_to_vae_latents(vae, latent))
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(weights)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights)
    detector = load_detector(model_path)
    image = generate_canvas(unet, text, vae, prompt, negative_prompt, seed)
    detections = detections::detect(detector, image, confidence = 0.3)
    selected = detections::filter(image, detections, top_k = 4)
    masks = map(detections::box_masks(image, selected), process = dilate)
    regions = regions::plan_mask_crops(masks, aspect = settings.size, padding = 32)
    refined = fold(regions, image, process = refine_region, unet = unet, text = text, vae = vae,
                   prompt = detail_prompt, negative_prompt = negative_prompt, seed = seed, settings = settings)
    saved_path = image::save(output_path, refined)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"anima/anima-preview-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/anima.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/anima-preview.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_06b_base.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/qwen_image_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/anima-preview-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'anima.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "anima", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "anima", params_backend = "cpu")
    vae = load_vae(vae_path, family = "anima", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"animatediff/animatediff-realisticvision-v6-img2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/animatediff.md — img2video

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/realisticVisionV60B1.safetensors"
    # @input {"type":"model","label":"Motion module","category":"motion_modules"}
    model_path = "models/motion_modules/mm_sd15_v3.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_path = "input/cat_with_sd_cpp_42.png"
    # @output {"label":"Output video"}
    output_path = "output/animatediff-realisticvision-v6-img2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 8
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 8

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 25
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "karras"
    # @input {"type":"number","label":"Strength","min":0,"max":1}
    strength = 0.75
}

fn main() {
    loras = load_loras(lora_paths)
    original_unet = load_unet(weights)
    base_unet = apply_loras(original_unet, loras, weights = lora_strengths)
    motion = animatediff::load(model_path)
    unet = animatediff::apply(base_unet, motion)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights)
    source = tensor::interpolate(image::load(input_path), size = [width, height], axes = [1, 2])
    encode_rng = make_rng("cuda", seed = seed)
    encoded = vae_to_unet_latents(vae, vae_encode(vae, image::to_f32(source), rng = encode_rng))
    base = tensor::broadcast_to(encoded, latent_shape(vae, width = width, height = height, batch = frames))
    rng = make_rng("cuda", seed = seed)
    pos = predictor(unet, encode_prompt(text, prompt), prediction = "eps")
    neg = predictor(unet, encode_prompt(text, negative_prompt), prediction = "eps")
    guided = cfg(pos, neg, scale = cfg_scale)
    full_sigmas = make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps)
    retained = math::min(math::floor(steps * strength) + 1, steps)
    sigmas = full_sigmas[steps - retained:]
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    video = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = video, fps_num = fps, fps_den = 1})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"animatediff/animatediff-realisticvision-v6-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/animatediff.md — Text-to-video

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/realisticVisionV60B1.safetensors"
    # @input {"type":"model","label":"Motion module","category":"motion_modules"}
    model_path = "models/motion_modules/mm_sd15_v3.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/animatediff-realisticvision-v6-txt2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "photo of coastline, rocks, storm weather, wind, waves, lightning"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 16
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 8

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 8.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    original_unet = load_unet(weights, params_backend = "cpu")
    base_unet = apply_loras(original_unet, loras, weights = lora_strengths)
    motion = animatediff::load(model_path, params_backend = "cpu")
    unet = animatediff::apply(base_unet, motion)
    base_text = load_text_encoder(weights, params_backend = "cpu")
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights, params_backend = "cpu")
    base = tensor::zeros(latent_shape(vae, width = width, height = height, batch = frames))
    rng = make_rng("cuda", seed = seed)
    pos = predictor(unet, encode_prompt(text, prompt), prediction = "eps")
    neg = predictor(unet, encode_prompt(text, negative_prompt), prediction = "eps")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    video = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = video, fps_num = fps, fps_den = 1})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"boogu_image/boogu-image-base-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/boogu_image.md — Boogu Image Base

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/boogu_image_base_bf16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/boogu-image-base-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "boogu_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "boogu_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "boogu_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"boogu_image/boogu-image-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/boogu_image.md — Boogu Image Edit

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/boogu_image_edit_bf16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/mmproj-Qwen3VL-8B-Instruct-F16.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference image"}
    reference_0_path = "input/flux/flux1-dev-q8_0.png"
    # @output {"label":"Output image","compare":"reference_0_path"}
    output_path = "output/boogu-image-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'boogu.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn main() {
    reference_0 = image::load(reference_0_path)
    width = tensor::shape(reference_0)[1]
    height = tensor::shape(reference_0)[2]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "boogu_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "boogu_image", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "boogu_image", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_0_original = image::to_f32(reference_0, channels = 3)
    reference_0_pixels = fit_reference_area(reference_0_original, math::min(1048576, width * height), 16, mode = "bilinear")
    reference_latent_0 = vae_to_dit_latents(vae, vae_encode(vae, reference_0_pixels, rng = encode_rng))

    positive = encode_prompt(text, prompt, width = width, height = height, media = [reference_0_original])
    negative = encode_prompt(text, negative_prompt, width = width, height = height, media = [reference_0_original])
    pos = predictor(model, positive, ref_latents = [reference_latent_0])
    neg = predictor(model, negative, ref_latents = [reference_latent_0])
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"chroma/chroma-unlocked-v40-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/chroma.md — Example

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/chroma-unlocked-v40-q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/clip/t5xxl_fp16.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/chroma-unlocked-v40-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'chroma.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "chroma", model_args = "chroma_use_dit_mask=false")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "chroma", model_args = "chroma_use_dit_mask=false", t5_path = text_path)
    vae = load_vae(vae_path, family = "chroma", model_args = "chroma_use_dit_mask=false")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"chroma_radiance/chroma1-radiance-v0-4-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/chroma_radiance.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Chroma1-Radiance-v0.4-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/clip/t5xxl_fp16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/chroma1-radiance-v0-4-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'chroma  radiance cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "chroma_radiance")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "chroma_radiance", t5_path = text_path)
    vae = load_vae(model_path, family = "chroma_radiance")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"comfy_tatami/comfy-tatami-pbr-maps.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/comfy_tatami.md — Estimate PBR material maps from a texture

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Qwen-Image-Edit-2509-Q4_K_M.gguf"
    # @input {"type":"model","label":"Base color LoRA","category":"loras"}
    basecolor_lora_path = "models/loras/comfy_tatami_basecolor.safetensors"
    # @input {"type":"model","label":"Roughness LoRA","category":"loras"}
    roughness_lora_path = "models/loras/comfy_tatami_roughness.safetensors"
    # @input {"type":"model","label":"AO LoRA","category":"loras"}
    ao_lora_path = "models/loras/comfy_tatami_ao.safetensors"
    # @input {"type":"model","label":"Height LoRA","category":"loras"}
    height_lora_path = "models/loras/comfy_tatami_height.safetensors"
    # @input {"type":"model","label":"Normal LoRA","category":"loras"}
    normal_lora_path = "models/loras/comfy_tatami_normal.safetensors"
    # @input {"type":"model","label":"Albedo VAE","category":"vae"}
    albedo_vae_path = "models/vae/marigold_v2_albedo_vae.safetensors"
    # @input {"type":"model","label":"Depth VAE","category":"vae"}
    depth_vae_path = "models/vae/marigold_v2_depth_log_stage2_vae.safetensors"
    # @input {"type":"model","label":"Normals VAE","category":"vae"}
    normals_vae_path = "models/vae/marigold_v2_normals_vae.safetensors"
    albedo_conditioning_path = "models/embeddings/marigold_v2_albedo_conditioning.safetensors"
    depth_conditioning_path = "models/embeddings/marigold_v2_depth_conditioning.safetensors"
    normals_conditioning_path = "models/embeddings/marigold_v2_normals_conditioning.safetensors"

    # @input {"type":"image","label":"Texture"}
    input_path = "input/texture.png"
    # @output {"label":"Base color","compare":"input_path"}
    basecolor_path = "output/comfy-tatami-basecolor_%05d.png"
    # @output {"label":"Roughness"}
    roughness_path = "output/comfy-tatami-roughness_%05d.png"
    # @output {"label":"Ambient occlusion"}
    ao_path = "output/comfy-tatami-ao_%05d.png"
    # @output {"label":"Height"}
    height_path = "output/comfy-tatami-height_%05d.png"
    # @output {"label":"Normal (OpenGL)"}
    normal_path = "output/comfy-tatami-normal_%05d.png"
    height_npy_path = "output/comfy-tatami-height_%05d.npy"

    # @input {"type":"integer","label":"Wrap padding","min":16,"step":16}
    wrap = 128
}

fn wrap_axis(x, axis, wrap) {
    size = tensor::shape(x)[axis]
    head = tensor::crop(x, axes = [axis], start = [size - wrap], size = [wrap])
    tail = tensor::crop(x, axes = [axis], start = [0], size = [wrap])
    return tensor::concat([head, x, tail], axis = axis)
}

fn sqrt_step(estimate, index, x) {
    return tensor::mul(tensor::add(estimate, tensor::div(x, estimate)), 0.5)
}

fn tensor_sqrt(x) {
    start = tensor::affine(x, scale = 0.5, offset = 0.5)
    return fold(tensor::to_list(tensor::arange(0, 16)), start, process = sqrt_step, x = x)
}

fn cbrt_step(estimate, index, x) {
    square = tensor::mul(estimate, estimate)
    return tensor::div(tensor::add(tensor::mul(estimate, 2.0), tensor::div(x, square)), 3.0)
}

# c^(1/2.4) = c^(1/4) * c^(1/6)
fn linear_to_srgb(x) {
    color = tensor::clamp(x, min = 0.0031308, max = 1)
    root = tensor_sqrt(color)
    sixth = fold(tensor::to_list(tensor::arange(0, 16)), tensor::affine(root, scale = 0.5, offset = 0.5), process = cbrt_step, x = root)
    curve = tensor::affine(tensor::mul(tensor_sqrt(root), sixth), scale = 1.055, offset = -0.055)
    linear = tensor::mul(tensor::clamp(x, min = 0, max = 1), 12.92)
    return tensor::lerp(linear, curve, weight = tensor::threshold(x, threshold = 0.0031308))
}

fn normalize_vectors(encoded) {
    vectors = tensor::affine(encoded, scale = 2, offset = -1)
    squares = tensor::mul(vectors, vectors)
    total = tensor::add(tensor::add(squares[:, :, 0:1], squares[:, :, 1:2]), squares[:, :, 2:3])
    length = tensor_sqrt(tensor::clamp(total, min = 0.000001, max = 16))
    return tensor::affine(tensor::div(vectors, length), scale = 0.5, offset = 0.5)
}

fn gray(pixels) {
    total = tensor::add(tensor::add(pixels[:, :, 0:1], pixels[:, :, 1:2]), pixels[:, :, 2:3])
    return tensor::div(total, 3.0)
}

# The depth VAE predicts distance, so the closest point gets height 1.
fn distance_to_height(distance) {
    shape = tensor::shape(distance)
    extent = [shape[0], shape[1]]
    highest = tensor::max_pool2d(distance, kernel = extent)
    lowest = tensor::min_pool2d(distance, kernel = extent)
    range = tensor::clamp(tensor::add(highest, tensor::mul(lowest, -1.0)), min = 0.000001, max = 1000)
    return tensor::div(tensor::add(highest, tensor::mul(distance, -1.0)), range)
}

fn gray_to_rgb(x) {
    return tensor::concat([x, x, x], axis = 2)
}

fn to_image(pixels) {
    return image::to_u8(tensor::clamp(pixels, min = 0, max = 1))
}

# One noise-free evaluation at t = 0.5. The map latent is the image latent minus the whole velocity, while an Euler step
# from 0.5 to 0 subtracts half of it, so the step is doubled.
fn estimate(pixels, model, vae, conditioning, wrap, rng) {
    shape = tensor::shape(pixels)
    padded = wrap_axis(wrap_axis(pixels, axis = 0, wrap = wrap), axis = 1, wrap = wrap)
    source = vae_to_dit_latents(vae, vae_encode(vae, padded, rng = rng, posterior = "mode"))
    predict = predictor(model, { crossattn = conditioning })
    stepped = sample(source, tensor::vector([0.5, 0.0]), predict = predict, rng = rng, method = "euler")
    latent = tensor::add(tensor::mul(stepped, 2.0), tensor::mul(source, -1.0))
    decoded = vae_decode(vae, dit_to_vae_latents(vae, latent), dtype = "f32")
    return tensor::crop(decoded, axes = [0, 1], start = [wrap, wrap], size = [shape[0], shape[1]])
}

fn main() {
    pixels = image::to_f32(image::load(input_path, channels = 3), channels = 3)
    rng = make_rng("cuda", seed = 0)
    base = load_dit(model_path, family = "qwen_image", params_backend = "cpu")

    albedo_vae = load_vae(albedo_vae_path, family = "qwen_image")
    albedo_conditioning = tensor::load(albedo_conditioning_path)
    basecolor_model = apply_lora(base, load_lora(basecolor_lora_path))
    basecolor = estimate(pixels, basecolor_model, albedo_vae, albedo_conditioning, wrap, rng)
    saved_basecolor = image::save(basecolor_path, to_image(linear_to_srgb(basecolor)))
    roughness_model = apply_lora(base, load_lora(roughness_lora_path))
    roughness = estimate(pixels, roughness_model, albedo_vae, albedo_conditioning, wrap, rng)
    saved_roughness = image::save(roughness_path, to_image(gray_to_rgb(gray(roughness))))

    depth_vae = load_vae(depth_vae_path, family = "qwen_image")
    depth_conditioning = tensor::load(depth_conditioning_path)
    ao_model = apply_lora(base, load_lora(ao_lora_path))
    ao = estimate(pixels, ao_model, depth_vae, depth_conditioning, wrap, rng)
    saved_ao = image::save(ao_path, to_image(gray_to_rgb(gray(ao))))
    height_model = apply_lora(base, load_lora(height_lora_path))
    height = distance_to_height(gray(estimate(pixels, height_model, depth_vae, depth_conditioning, wrap, rng)))
    saved_height = image::save(height_path, to_image(gray_to_rgb(height)))
    tensor::save(height_npy_path, height)

    normals_vae = load_vae(normals_vae_path, family = "qwen_image")
    normals_conditioning = tensor::load(normals_conditioning_path)
    normal_model = apply_lora(base, load_lora(normal_lora_path))
    normal = estimate(pixels, normal_model, normals_vae, normals_conditioning, wrap, rng)
    saved_normal = image::save(normal_path, to_image(normalize_vectors(normal)))

    return {
        basecolor_path = saved_basecolor,
        roughness_path = saved_roughness,
        ao_path = saved_ao,
        height_path = saved_height,
        normal_path = saved_normal
    }
}
)SD_DGL_TEMPLATE"sv},
        {"distilled_sd/sdxs-512-dreamshaper-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/distilled_sd.md — SDXS-512-DreamShaper

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/sdxs.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sdxs-512-dreamshaper-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "portrait of a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 1
    # @input {"type":"sampler","label":"Method"}
    method = "euler_a"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_unet(model_path, family = "sdxs_512_ds")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    base_text = load_text_encoder(model_path, family = "sdxs_512_ds")
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(model_path, family = "sdxs_512_ds")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"distilled_sd/ssd1b-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/distilled_sd.md — SSD1B

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/SSD-1B-A1111.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/ssd1b-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""
    # @input {"type":"checkbox","label":"Zero negative"}
    zero_negative = true

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler_a"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn sdxl_zero_text(cond) {
    zeroed = zero_out(cond, fields = ["crossattn"])
    pooled_zeros = tensor::zeros_like(cond.vector[:1280])
    adm = tensor::replace_slice(cond.vector, pooled_zeros, axis = 0, start = 0)
    return {crossattn = zeroed.crossattn, vector = adm}
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_unet(model_path, family = "sdxl_ssd1b")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    base_text = load_text_encoder(model_path, family = "sdxl_ssd1b")
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(model_path, family = "sdxl_ssd1b", conv_scale = 0.03125)

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative_text = encode_prompt(text, negative_prompt, width = width, height = height)
    negative = if zero_negative {
        sdxl_zero_text(negative_text)
    } else {
        {crossattn = negative_text.crossattn, vector = negative_text.vector}
    }
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ernie_image/ernie-image-turbo-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ernie_image.md — ERNIE-Image-Turbo

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ernie-image-turbo.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/ministral-3-3b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/ernie-image-turbo-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 8
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ernie_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ernie_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "ernie_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ernie_image/ernie-image-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ernie_image.md — ERNIE-Image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ernie-image-UD-Q4_K_M.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/ministral-3-3b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/ernie-image-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ernie_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ernie_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "ernie_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"esrgan/realesrgan-x4plus-anime-6b-upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/esrgan.md — standalone image upscaling

var {
    # @input {"type":"text","label":"Upscaler"}
    upscaler_path = "models/upscale_models/RealESRGAN_x4plus_anime_6B.pth"

    # @input {"type":"image","label":"Input image"}
    input_path = "input/input.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/realesrgan-x4plus-anime-6b-upscale_%05d.png"
}

fn main() {
    upscaler = load_upscaler(upscaler_path)
    image = image::load(input_path)
    output = upscale(upscaler, image)
    saved_path = image::save(output_path, output)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"esrgan/sd1-5-txt2img-esrgan.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/esrgan.md — CLI

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/v1-5-pruned-emaonly.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"text","label":"Upscaler"}
    upscaler_path = "models/upscale_models/RealESRGAN_x4plus_anime_6B.pth"

    # @output {"label":"Output image"}
    output_path = "output/sd1-5-txt2img-esrgan_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler_a"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_unet(model_path, family = "sd1")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    base_text = load_text_encoder(model_path, family = "sd1")
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(model_path, family = "sd1")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    upscaler = load_upscaler(upscaler_path)
    enlarged = upscale(upscaler, image)
    saved_path = image::save(output_path, enlarged)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"fibo2/fibo2-dev-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/fibo2.md — Fibo 2.0 Dev

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/fibo2_dev_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3-VL-4B-Instruct-mmproj-BF16.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/flux/flux1-dev-q8_0.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/fibo2-dev-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'fibo2.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn center_crop_reference(input, width, height) {
    shape = tensor::shape(input)
    scale = tensor::maximum(tensor::vector([width / shape[0]]), tensor::vector([height / shape[1]]))[0]
    resized_width = math::ceil(shape[0] * scale)
    resized_height = math::ceil(shape[1] * scale)
    resized = tensor::interpolate(input, size = [resized_width, resized_height], mode = "lanczos")
    return tensor::crop(resized, axes = [0, 1], start = [math::floor((resized_width - width) / 2), math::floor((resized_height - height) / 2)], size = [width, height])
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "fibo2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "fibo2", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "fibo2", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = center_crop_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    positive = encode_prompt(text, prompt, width = width, height = height, media = reference_pixels)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, ref_latents = reference_latents, ref_index_mode = "increase")
    neg = predictor(model, negative, ref_latents = reference_latents, ref_index_mode = "increase")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"fibo2/fibo2-dev-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/fibo2.md — Fibo 2.0 Dev

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/fibo2_dev_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3-VL-4B-Instruct-mmproj-BF16.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/fibo2-dev-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'fibo2.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "fibo2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "fibo2", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "fibo2", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"fibo2/fibo2-edit-turbo.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/fibo2.md — Fibo 2.0 Edit Turbo

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/fibo2_edit_turbo_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3-VL-4B-Instruct-mmproj-BF16.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/flux/flux1-dev-q8_0.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/fibo2-edit-turbo_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'fibo2.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn center_crop_reference(input, width, height) {
    shape = tensor::shape(input)
    scale = tensor::maximum(tensor::vector([width / shape[0]]), tensor::vector([height / shape[1]]))[0]
    resized_width = math::ceil(shape[0] * scale)
    resized_height = math::ceil(shape[1] * scale)
    resized = tensor::interpolate(input, size = [resized_width, resized_height], mode = "lanczos")
    return tensor::crop(resized, axes = [0, 1], start = [math::floor((resized_width - width) / 2), math::floor((resized_height - height) / 2)], size = [width, height])
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "fibo2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "fibo2", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "fibo2", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = center_crop_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    condition = encode_prompt(text, prompt, width = width, height = height, media = reference_pixels)
    predict = predictor(model, condition, ref_latents = reference_latents, ref_index_mode = "increase")
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux/flux1-dev-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux.md — Flux-dev

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux1-dev-q8_0.gguf"
    # @input {"type":"model","label":"CLIP-L","category":"text_encoders"}
    clip_l_path = "models/clip/clip_l.safetensors"
    # @input {"type":"model","label":"T5","category":"text_encoders"}
    t5_path = "models/clip/t5xxl_fp16.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/flux1-dev-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'flux.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(clip_l_path, clip_l_path = clip_l_path, family = "flux", t5_path = t5_path)
    vae = load_vae(vae_path, family = "flux")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux/flux1-kontext-dev-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/kontext.md — Example

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux1-kontext-dev-q8_0.gguf"
    # @input {"type":"model","label":"CLIP-L","category":"text_encoders"}
    clip_l_path = "models/clip/clip_l.safetensors"
    # @input {"type":"model","label":"T5","category":"text_encoders"}
    t5_path = "models/clip/t5xxl_fp16.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference image"}
    reference_0_path = "input/flux1-dev-q8_0.png"
    # @output {"label":"Output image","compare":"reference_0_path"}
    output_path = "output/flux1-kontext-dev-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'kontext.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn main() {
    reference_0 = image::load(reference_0_path)
    width = tensor::shape(reference_0)[1]
    height = tensor::shape(reference_0)[2]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(clip_l_path, clip_l_path = clip_l_path, family = "flux", t5_path = t5_path)
    vae = load_vae(vae_path, family = "flux")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_0_original = image::to_f32(reference_0, channels = 3)
    reference_0_pixels = fit_reference_area(reference_0_original, math::min(1048576, width * height), 16, mode = "bilinear")
    reference_latent_0 = vae_to_dit_latents(vae, vae_encode(vae, reference_0_pixels, rng = encode_rng))

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, ref_latents = [reference_latent_0])
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux/flux1-schnell-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux.md — Flux-schnell

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux1-schnell-q8_0.gguf"
    # @input {"type":"model","label":"CLIP-L","category":"text_encoders"}
    clip_l_path = "models/clip/clip_l.safetensors"
    # @input {"type":"model","label":"T5","category":"text_encoders"}
    t5_path = "models/clip/t5xxl_fp16.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/flux1-schnell-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'flux.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(clip_l_path, clip_l_path = clip_l_path, family = "flux", t5_path = t5_path)
    vae = load_vae(vae_path, family = "flux")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux2/flux2-dev-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux2.md — Flux.2-dev

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux2-dev-Q4_K_S.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Mistral-Small-3.2-24B-Instruct-2506-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/kontext_input.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/flux2-dev-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'flux2-dev.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux2"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn prepare_reference(original, width, height) {
    return fit_reference_area(original, math::min(1048576, width * height), 16, mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux2", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux2", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, ref_latents = reference_latents, ref_index_mode = "increase")
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux2/flux2-klein-4b-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux2.md — Flux.2 klein 4B / Flux.2 klein base 4B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-2-klein-4b.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_4b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/kontext_input.png"]
    # @output {"label":"Edited image","compare":"reference_paths"}
    output_path = "output/flux2-klein-4b-edit_%05d.png"

    # @input {"type":"textarea","label":"Edit instruction"}
    prompt = "change 'flux.cpp' to 'klein.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1,"max":50}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux2"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn prepare_reference(original, width, height) {
    return fit_reference_area(original, math::min(1048576, width * height), 16, mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux2_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux2_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux2_klein", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, ref_latents = reference_latents, ref_index_mode = "increase")
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux2/flux2-klein-4b-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux2.md — Flux.2 klein 4B / Flux.2 klein base 4B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-2-klein-4b.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_4b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/flux2-klein-4b-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux2"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux2_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux2_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux2_klein", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux2/flux2-klein-9b-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux2.md — Flux.2 klein 9B / Flux.2 klein base 9B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-2-klein-9b.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_8b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/kontext_input.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/flux2-klein-9b-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'klein.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux2"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn prepare_reference(original, width, height) {
    return fit_reference_area(original, math::min(1048576, width * height), 16, mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux2_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux2_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux2_klein", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, ref_latents = reference_latents, ref_index_mode = "increase")
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux2/flux2-klein-9b-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux2.md — Flux.2 klein 9B / Flux.2 klein base 9B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-2-klein-9b.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_8b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/flux2-klein-9b-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux2"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux2_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux2_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux2_klein", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux2/flux2-klein-base-4b-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux2.md — Flux.2 klein 4B / Flux.2 klein base 4B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-2-klein-base-4b.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_4b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/flux2-klein-base-4b-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux2"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux2_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux2_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux2_klein", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux2/flux2-klein-base-9b-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux2.md — Flux.2 klein 9B / Flux.2 klein base 9B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-2-klein-base-9b.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_8b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/flux2-klein-base-9b-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux2"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux2_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux2_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux2_klein", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux3/flux3-image-klein-base-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux3.md — FLUX.3 Image Klein Base

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-3-image-klein-base.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/flux3-image-klein-base-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'flux3.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux3_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux3_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux3_klein", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux3/flux3-image-klein-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux3.md — FLUX.3 Image Klein

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-3-image-klein.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1,"max":10}
    reference_paths = ["assets/flux/flux1-dev-q8_0.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/flux3-image-klein-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'flux3-image-klein.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 16
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn prepare_reference(original, width, height) {
    return fit_reference_area(original, math::min(1048576, width * height), 16, mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux3_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux3_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux3_klein", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, ref_latents = reference_latents, ref_index_mode = "increase")
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"flux3/flux3-image-klein-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/flux3.md — FLUX.3 Image Klein

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/flux-3-image-klein.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/flux3-image-klein-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'flux3.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 16
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "flux3_klein", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "flux3_klein", params_backend = "cpu")
    vae = load_vae(vae_path, family = "flux3_klein", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"hidream_o1_image/hidream-o1-image-dev-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/hidream_o1_image.md — HiDream-O1-Image-Dev

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/hidream_o1_image_dev_bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/hidream-o1-image-dev-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'hidream o1 cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 28
    # @input {"type":"sampler","label":"Method"}
    method = "lcm"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "lcm"
    # @input {"type":"number","label":"Noise scale"}
    noise_scale = 8.0
    # @input {"type":"text","label":"Extra sample args"}
    extra_sample_args = "noise_scale_start=7.5,noise_scale_end=7.5,noise_clip_std=2.5"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "hidream_o1")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(model_path, family = "hidream_o1")
    vae = load_vae(model_path, family = "hidream_o1")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    noise = tensor::affine(tensor::randn_like(base, rng = rng), scale = noise_scale)
    start = add_noise(predict, base, noise, sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng, extra_args = extra_sample_args)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"hunyuan_video/hunyuanvideo1-5-720p-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/hunyuan_video.md — Text-to-video example

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/hunyuanvideo1.5_720p_t2v_fp16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_2.5_vl_7b.safetensors"
    # @input {"type":"model","label":"T5","category":"text_encoders"}
    t5_path = "models/text_encoders/byt5_small_glyphxl_fp16.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/hunyuanvideo15_vae_fp16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/hunyuanvideo1-5-720p-txt2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1280
    # @input {"type":"integer","label":"Height"}
    height = 720
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "hunyuan_video", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "hunyuan_video", params_backend = "cpu", t5_path = t5_path)
    vae = load_vae(vae_path, family = "hunyuan_video", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent), tiling = tiling())
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ideogram4/ideogram4-6-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ideogram4.md — Ideogram 4.6 dev

var {
    # @input {"type":"text","label":"Diffusion model"}
    model_path = "models/Ideogram-4.6-dev/transformer/diffusion_pytorch_model.safetensors.index.json"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"text","label":"VAE"}
    vae_path = "models/Ideogram-4.6-dev/vae/diffusion_pytorch_model.safetensors"
    # @input {"type":"image","label":"Reference"}
    reference_path = "input.png"
    # @output {"label":"Output image","compare":"reference_path"}
    output_path = "output/ideogram4-6-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "<|im_start|>user\nChange the hat to deep green and keep the rest of the image the same.<|im_end|>\n"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024
    # @input {"type":"integer","label":"Steps","min":1}
    steps = 12
    # @input {"type":"integer","label":"Seed"}
    seed = 42
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ideogram4_6", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ideogram4_6", params_backend = "cpu")
    vae = load_vae(vae_path, family = "ideogram4_6", params_backend = "cpu")

    reference = image::to_f32(image::load(reference_path), channels = 3)
    reference_shape = tensor::shape(reference)
    aligned_size = [math::floor(reference_shape[0] / 32) * 32, math::floor(reference_shape[1] / 32) * 32]
    reference_size = tensor::maximum(tensor::vector(aligned_size, dtype = "i64"), tensor::full([2], 32, dtype = "i64"))
    pixels = tensor::interpolate(reference, size = reference_size, mode = "bicubic")
    rng = make_rng("cuda", seed = seed)
    reference_latent = vae_to_dit_latents(vae, vae_encode(vae, pixels, posterior = "mode", rng = rng))

    condition = encode_prompt(text, prompt, width = width, height = height, raw = true)
    predict = predictor(model, condition, ref_latents = [reference_latent])
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = "logit_normal")
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = "euler", rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ideogram4/ideogram4-6-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ideogram4.md — Ideogram 4.6 dev

var {
    # @input {"type":"text","label":"Diffusion model"}
    model_path = "models/Ideogram-4.6-dev/transformer/diffusion_pytorch_model.safetensors.index.json"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"text","label":"VAE"}
    vae_path = "models/Ideogram-4.6-dev/vae/diffusion_pytorch_model.safetensors"
    # @output {"label":"Output image"}
    output_path = "output/ideogram4-6-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A ginger cat in a tiny wizard hat reading a spellbook"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024
    # @input {"type":"integer","label":"Steps","min":1}
    steps = 12
    # @input {"type":"integer","label":"Seed"}
    seed = 42
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ideogram4_6", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ideogram4_6", params_backend = "cpu")
    vae = load_vae(vae_path, family = "ideogram4_6", params_backend = "cpu")

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = "logit_normal")
    rng = make_rng("cuda", seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = "euler", rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ideogram4/ideogram4-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ideogram4.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ideogram4-Q8_0.gguf"
    # @input {"type":"model","label":"Negative diffusion model","category":"diffusion_models"}
    negative_model_path = "models/diffusion_models/ideogram4_uncond-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/ideogram4-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "{\"high_level_description\":\"A square 1024 x 1024 luxury fashion magazine cover featuring exactly one short chubby fluffy cat as the main model. The cat sits on a soft ivory studio floor, facing the viewer with a stylish calm expression, wearing tiny black sunglasses, a red silk scarf, and a small gold collar charm. In front of the cat on the floor is a wide horizontal luxury nameplate that clearly reads ideogram4.cpp. The whole design feels premium, fashionable, clean, and editorial.\",\"style_description\":{\"aesthetics\":\"luxury fashion magazine cover, high-end pet couture campaign, minimalist editorial design, elegant studio photography, soft paper texture, refined typography, fashionable and polished\",\"lighting\":\"Soft diffused studio lighting, gentle spotlight on the cat, subtle floor shadow, warm ivory highlights, clean separation between subject and background\",\"photo\":\"high-resolution fashion editorial photography look, front-facing cat portrait, crisp fur details, glossy sunglasses, clear readable nameplate text, shallow depth of field\",\"medium\":\"mixed media fashion photography and premium editorial graphic design\",\"color_palette\":[\"#F4EFE7\",\"#111111\",\"#D8B56D\",\"#B73A3A\",\"#FFFFFF\",\"#8A7A6A\"]},\"compositional_deconstruction\":{\"canvas\":\"Square 1024 x 1024 canvas with a normal upright orientation. Do not rotate the poster or any text. Use a clean fashion magazine cover layout.\",\"background\":\"Warm ivory studio backdrop with subtle paper grain, a soft spotlight gradient, faint floor shadow, and a few minimal gold editorial lines. The background is spacious, premium, and uncluttered.\",\"layout\":\"Top center has a small elegant headline. Center area features one cat as the main fashion model. Lower foreground has a wide horizontal luxury nameplate placed on the floor in front of the cat. Bottom center has a small footer. All text is horizontal, upright, and readable left to right.\",\"elements\":[{\"type\":\"text\",\"desc\":\"Top center headline reading LOOK WHAT I FOUND in a refined high-fashion serif font. The headline is horizontal, centered, elegant, and secondary to the nameplate text.\"},{\"type\":\"obj\",\"desc\":\"Exactly one short chubby fluffy cat sitting in the center like a luxury fashion model. The cat has a large round head, compact body, short legs, soft detailed fur, expressive eyes, and a calm confident pose. The cat is cute and rounded, not tall, not stretched, not duplicated.\"},{\"type\":\"obj\",\"desc\":\"Tiny glossy black sunglasses worn naturally by the cat, slightly oversized but still showing the cat face clearly. The sunglasses add a chic fashion-editorial attitude.\"},{\"type\":\"obj\",\"desc\":\"A red silk scarf tied neatly around the cat neck, with soft folds and a couture feeling. The scarf must not cover the cat face or the nameplate.\"},{\"type\":\"obj\",\"desc\":\"A small gold collar charm or fashion accessory under the scarf, subtle and premium, adding a luxury campaign detail.\"},{\"type\":\"obj\",\"desc\":\"In the lower foreground, place a wide horizontal luxury nameplate on the floor in front of the cat. The nameplate is low, flat, landscape-oriented, much wider than tall, like a fashion show seat card or premium display plaque. It is centered, front-facing, level, and fully visible. It must not become vertical, tall, standing, rotated, or side-facing.\"},{\"type\":\"text\",\"desc\":\"Print the exact text ideogram4.cpp only on the wide horizontal nameplate. Use clean bold black lettering, perfectly spelled, lowercase, with the number 4 and .cpp extension. The text must fit completely inside the nameplate, stay horizontal, and be readable from left to right.\"},{\"type\":\"obj\",\"desc\":\"Add sparse premium editorial accents around the edges: thin gold lines, small code brackets, tiny cursor marks, subtle dots, and minimal geometric details. No extra cats, no stickers, no animal faces, no busy decorations.\"},{\"type\":\"text\",\"desc\":\"Bottom center footer reading tiny paws, big compile energy in a small refined monospace or editorial font. The footer is horizontal, centered, understated, and much smaller than the nameplate text.\"}]}}"
    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "logit_normal"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ideogram4", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    negative_model = load_dit(negative_model_path, family = "ideogram4", params_backend = "cpu")
    text = load_text_encoder(text_path, family = "ideogram4", params_backend = "cpu")
    vae = load_vae(vae_path, family = "ideogram4", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = {vector = tensor::vector([1])}
    pos = predictor(model, positive)
    neg = predictor(negative_model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(pos, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ip_adapter/ip-adapter-plus-sd1-5.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ip_adapter.md — Plus variants

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/sd_v1.5.safetensors"
    # @input {"type":"model","label":"Vision encoder","category":"clip_vision"}
    vision_encoder_path = "models/clip_vision/clip_vision_h.safetensors"
    # @input {"type":"model","label":"IP-Adapter","category":"ipadapter"}
    ip_adapter_path = "models/ipadapter/ip-adapter-plus_sd15.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_path = "input/reference.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/ip-adapter-plus-sd1-5_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a woman, best quality"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "lowres, bad anatomy"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 30
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "dpm++2m"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "karras"
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(weights)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights)
    vision = load_vision_encoder(vision_encoder_path)
    adapter = ip_adapter::load(ip_adapter_path, family = "sd1")
    reference = image::load(input_path)
    embedding = encode_vision(vision, reference)
    positive_image = ip_adapter::project(adapter, embedding)
    negative_embedding = encode_vision(vision, reference, zero_input = true)
    negative_image = ip_adapter::project(adapter, negative_embedding)
    positive = ip_adapter::apply(encode_prompt(text, prompt, width = width, height = height), adapter, positive_image, strength = 0.8)
    negative = ip_adapter::apply(encode_prompt(text, negative_prompt, width = width, height = height), adapter, negative_image, strength = 0.8)
    pos = predictor(unet, positive, prediction = "eps")
    neg = predictor(unet, negative, prediction = "eps")
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps)
    rng = make_rng("cuda", seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ip_adapter/ip-adapter-sd1-5.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ip_adapter.md — Example (SD 1.5)

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/sd_v1.5.safetensors"
    # @input {"type":"model","label":"Vision encoder","category":"clip_vision"}
    vision_encoder_path = "models/clip_vision/clip_vision_h.safetensors"
    # @input {"type":"model","label":"IP-Adapter","category":"ipadapter"}
    ip_adapter_path = "models/ipadapter/ip-adapter_sd15.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_path = "input/reference.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/ip-adapter-sd1-5_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a woman, best quality"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "lowres, bad anatomy"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 30
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "dpm++2m"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "karras"
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(weights)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights)
    vision = load_vision_encoder(vision_encoder_path)
    adapter = ip_adapter::load(ip_adapter_path, family = "sd1")
    embedding = encode_vision(vision, image::load(input_path), pooled = true)
    positive_image = ip_adapter::project(adapter, embedding)
    negative_image = ip_adapter::project(adapter, tensor::zeros_like(embedding))
    positive = ip_adapter::apply(encode_prompt(text, prompt, width = width, height = height), adapter, positive_image, strength = 0.8)
    negative = ip_adapter::apply(encode_prompt(text, negative_prompt, width = width, height = height), adapter, negative_image, strength = 0.8)
    pos = predictor(unet, positive, prediction = "eps")
    neg = predictor(unet, negative, prediction = "eps")
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps)
    rng = make_rng("cuda", seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ip_adapter/ip-adapter-sdxl-controlnet.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ip_adapter.md — Combining with Control Net

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/sdxl.safetensors"
    # @input {"type":"model","label":"Vision encoder","category":"clip_vision"}
    vision_encoder_path = "models/clip_vision/clip_vision_h.safetensors"
    # @input {"type":"model","label":"IP-Adapter","category":"ipadapter"}
    ip_adapter_path = "models/ipadapter/ip-adapter_sdxl_vit-h.safetensors"
    # @input {"type":"model","label":"ControlNet","category":"controlnet"}
    control_path = "models/controlnet/OpenPoseXL2.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_path = "input/character.png"
    # @input {"type":"image","label":"Control image"}
    control_image_path = "input/pose.png"
    # @output {"label":"Output image"}
    output_path = "output/ip-adapter-sdxl-controlnet_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a character, side view"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""
    # @input {"type":"checkbox","label":"Zero negative"}
    zero_negative = true

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 25
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn sdxl_zero_text(cond) {
    zeroed = zero_out(cond, fields = ["crossattn"])
    pooled_zeros = tensor::zeros_like(cond.vector[:1280])
    adm = tensor::replace_slice(cond.vector, pooled_zeros, axis = 0, start = 0)
    return {crossattn = zeroed.crossattn, vector = adm}
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(weights)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights, conv_scale = 0.03125)
    vision = load_vision_encoder(vision_encoder_path)
    adapter = ip_adapter::load(ip_adapter_path, family = "sdxl")
    embedding = encode_vision(vision, image::load(input_path), pooled = true)
    positive_image = ip_adapter::project(adapter, embedding)
    negative_image = ip_adapter::project(adapter, tensor::zeros_like(embedding))
    positive = ip_adapter::apply(encode_prompt(text, prompt, width = width, height = height), adapter, positive_image, strength = 0.9)
    negative_text = encode_prompt(text, negative_prompt, width = width, height = height)
    negative_condition = if zero_negative {
        sdxl_zero_text(negative_text)
    } else {
        {crossattn = negative_text.crossattn, vector = negative_text.vector}
    }
    negative = ip_adapter::apply(negative_condition, adapter, negative_image, strength = 0.9)
    control = controlnet::load(control_path, family = "sdxl")
    hint = fit_canvas(image::load(control_image_path), width, height, mode = "nearest")
    controlled_positive = controlnet::apply(positive, control, hint, strength = 0.8)
    controlled_negative = controlnet::apply(negative, control, hint, strength = 0.8)
    pos = predictor(unet, controlled_positive, prediction = "eps")
    neg = predictor(unet, controlled_negative, prediction = "eps")
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps)
    rng = make_rng("cuda", seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent), tiling = tiling())
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ip_adapter/ip-adapter-sdxl.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ip_adapter.md — Example (SDXL)

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/sdxl.safetensors"
    # @input {"type":"model","label":"Vision encoder","category":"clip_vision"}
    vision_encoder_path = "models/clip_vision/clip_vision_h.safetensors"
    # @input {"type":"model","label":"IP-Adapter","category":"ipadapter"}
    ip_adapter_path = "models/ipadapter/ip-adapter_sdxl_vit-h.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_path = "input/reference.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/ip-adapter-sdxl_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a woman, best quality"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "lowres, bad anatomy"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 25
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "dpm++2m"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "karras"
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(weights)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights, conv_scale = 0.03125)
    vision = load_vision_encoder(vision_encoder_path)
    adapter = ip_adapter::load(ip_adapter_path, family = "sdxl")
    embedding = encode_vision(vision, image::load(input_path), pooled = true)
    positive_image = ip_adapter::project(adapter, embedding)
    negative_image = ip_adapter::project(adapter, tensor::zeros_like(embedding))
    positive = ip_adapter::apply(encode_prompt(text, prompt, width = width, height = height), adapter, positive_image, strength = 0.8)
    negative = ip_adapter::apply(encode_prompt(text, negative_prompt, width = width, height = height), adapter, negative_image, strength = 0.8)
    pos = predictor(unet, positive, prediction = "eps")
    neg = predictor(unet, negative, prediction = "eps")
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps)
    rng = make_rng("cuda", seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent), tiling = tiling())
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"iris/iris-3b-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/iris.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/iris-3b.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/iris-3b-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "iris_3b")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "iris_3b")
    base = tensor::zeros([width, height, 3, 1])

    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    pixels = tensor::clamp(tensor::affine(latent, scale = 0.5, offset = 0.5), 0, 1)
    image = image::to_u8(pixels)
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"kandinsky_imagesr/flash-upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/Kandinsky-ImageSR-2.0-Flash-INT8-ConvRot.safetensors", url: "https://huggingface.co/kandinskylab/Kandinsky-ImageSR-2.0-Flash-INT8-ConvRot/resolve/b20680de1a5f756a0fa0c4f25683c656460263e2/Kandinsky-ImageSR-2.0-Flash-INT8-ConvRot.safetensors", sha256: 8f40eb1821cf3391f54a688fa955c701d06cd577b27ac5b191636b6bd85f38d9
# model-source: path: "models/vae/ae.sft", url: "https://huggingface.co/Comfy-Org/Z-Image-Turbo/resolve/6fc90a3b1b653e935a0d175e260736de25b84df5/split_files/vae/ae.safetensors", sha256: afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38
# docs/models/kandinsky_imagesr.md

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/Kandinsky-ImageSR-2.0-Flash-INT8-ConvRot.safetensors"
    # @input {"type":"model","label":"FLUX.1 VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"image","label":"Input image"}
    input_path = "assets/ernie_image/turbo_example.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/flash-upscale_%05d.png"
    # @input {"type":"integer","label":"Scale (1, 2 or 4)","min":1,"max":4}
    upscale_factor = 2
    # @input {"type":"integer","label":"Creativity","min":0,"max":8}
    creativity = 4
}

fn calibrated_timestep(factor, level) {
    x1 = tensor::vector([0.005, 0.015, 0.025, 0.035, 0.05, 0.07, 0.086, 0.10, 0.118])
    x2 = tensor::vector([0.07, 0.086, 0.118, 0.134, 0.15, 0.18, 0.21, 0.27, 0.30])
    x4 = tensor::vector([0.17, 0.1885, 0.207, 0.2255, 0.244, 0.278, 0.312, 0.346, 0.38])
    levels = [x1, x2, tensor::vector([]), x4][factor - 1]
    return tensor::index_select(levels, axis = 0, indices = [level])[0]
}

fn edge_indices(start, count, length) {
    indices = tensor::cast(tensor::arange(start, start + count), "f64")
    return tensor::cast(tensor::clamp(indices, 0, length - 1), "i64")
}

fn pad_indices(length) {
    # A 31-token neighborhood spans 496 pixels on the 16-pixel patch grid.
    aligned = math::ceil_div(length, 16) * 16
    return edge_indices(0, aligned + 496 - math::min(aligned, 496), length)
}

fn blur_axis(pixels, axis, radius) {
    length = tensor::shape(pixels)[axis]
    left = tensor::index_select(pixels, axis, edge_indices(-radius, length, length))
    right = tensor::index_select(pixels, axis, edge_indices(radius, length, length))
    return tensor::add(tensor::mul(pixels, 0.5), tensor::mul(tensor::add(left, right), 0.25))
}

fn lowpass(delta, radius) {
    return blur_axis(blur_axis(delta, 0, radius), 1, radius)
}

fn main() {
    timestep = calibrated_timestep(upscale_factor, creativity)
    dit = load_dit(dit_path, attn_type = "flash")
    vae = load_vae(vae_path, family = "flux")
    input = image::to_f32(image::load(input_path), channels = 3)
    shape = tensor::shape(input)
    width = shape[0] * upscale_factor
    height = shape[1] * upscale_factor
    ref = tensor::clamp(tensor::interpolate(input, [width, height], mode = "bicubic"), 0, 1)
    padded_x = tensor::index_select(ref, axis = 0, indices = pad_indices(width))
    padded = tensor::index_select(padded_x, axis = 1, indices = pad_indices(height))

    # Only the VAE is tiled. All Flash attention windows share one latent.
    tiles = tiling(tile_size_w = 1024, tile_size_h = 1024, target_overlap = 0.25)
    rng = make_rng("cuda", seed = 42)
    encoded = vae_encode(vae, padded, rng = rng, posterior = "mode", tiling = tiles)
    latent = tensor::mul(encoded, 0.3611)
    restored = sample(latent, tensor::vector([timestep, 0.0]), predict = predictor(dit, {}), method = "euler", rng = rng)
    decoded = vae_decode(vae, tensor::div(restored, 0.3611), dtype = "f32", tiling = tiles)
    cropped = tensor::crop(decoded, axes = [0, 1], start = [0, 0], size = [width, height])

    delta = tensor::add(ref, tensor::mul(cropped, -1.0))
    correction = fold([1, 2, 4, 8, 16], delta, process = lowpass)
    output = image::to_u8(tensor::clamp(tensor::add(cropped, correction), 0, 1))
    saved_path = image::save(output_path, output)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"kandinsky_imagesr/upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/Kandinsky-ImageSR-2.0-INT8-ConvRot.safetensors", url: "https://huggingface.co/kandinskylab/Kandinsky-ImageSR-2.0-INT8-ConvRot/resolve/5e70a96166b13154cad9f773d1fc3d66a27f3946/Kandinsky-ImageSR-2.0-INT8-ConvRot.safetensors", sha256: 0235bdb16fa3c6c1169975b247f70f52127ceecae76b58399955a2172ddaf084
# model-source: path: "models/vae/ae.sft", url: "https://huggingface.co/Comfy-Org/Z-Image-Turbo/resolve/6fc90a3b1b653e935a0d175e260736de25b84df5/split_files/vae/ae.safetensors", sha256: afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38
# docs/models/kandinsky_imagesr.md

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/Kandinsky-ImageSR-2.0-INT8-ConvRot.safetensors"
    # @input {"type":"model","label":"FLUX.1 VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"image","label":"Input image"}
    input_path = "assets/ernie_image/turbo_example.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/upscale_%05d.png"
    # @input {"type":"integer","label":"Scale (1, 2 or 4)","min":1,"max":4}
    upscale_factor = 2
    # @input {"type":"integer","label":"Creativity","min":0,"max":8}
    creativity = 4
    # Keep existing --dgl-arg upscale_4x=true invocations working.
    upscale_4x = false
}

fn calibrated_timestep(factor, level) {
    x1 = tensor::vector([0.005, 0.015, 0.025, 0.035, 0.05, 0.07, 0.086, 0.10, 0.118])
    x2 = tensor::vector([0.07, 0.086, 0.118, 0.134, 0.15, 0.18, 0.21, 0.27, 0.30])
    x4 = tensor::vector([0.17, 0.1885, 0.207, 0.2255, 0.244, 0.278, 0.312, 0.346, 0.38])
    levels = [x1, x2, tensor::vector([]), x4][factor - 1]
    # index_select rejects negative levels instead of counting from the end.
    return tensor::index_select(levels, axis = 0, indices = [level])[0]
}

fn double_angle(weight, step) {
    return tensor::mul(weight, tensor::affine(weight, scale = -4, offset = 4))
}

fn hann_window() {
    # Hann(i) = sin(pi*i/1024)^2. Start at 1/32 of the angle and double it five times.
    angle = tensor::mul(tensor::cast(tensor::arange(0, 1024), "f32"), 3.141592653589793 / 32768)
    squared = tensor::mul(angle, angle)
    sine = tensor::mul(angle, tensor::add(1, tensor::mul(squared, tensor::affine(squared, scale = 1 / 120, offset = -1 / 6))))
    return fold([0, 1, 2, 3, 4], tensor::mul(sine, sine), process = double_angle)
}

fn boundary_window(window, index, count) {
    left = tensor::full([512], 1 - math::min(1, index))
    right = tensor::full([512], 1 - math::min(1, count - index - 1))
    return tensor::maximum(window, tensor::concat([left, right], axis = 0))
}

fn pad_indices(length, tile) {
    padded = length + tile - math::min(length, tile)
    indices = tensor::cast(tensor::arange(0, padded), "f64")
    return tensor::cast(tensor::clamp(indices, 0, length - 1), "i64")
}

fn upscale_tile(state, index, pixels, geometry, predict, vae, rng, sigmas, window) {
    cols = geometry.cols
    row = math::floor(index / cols)
    col = index - row * cols
    side = geometry.side
    left = math::min(col * geometry.stride, geometry.width - side)
    top = math::min(row * geometry.stride, geometry.height - side)
    tile = tensor::crop(pixels, axes = [0, 1], start = [left, top], size = [side, side])
    enlarged = tensor::clamp(tensor::interpolate(tile, [1024, 1024], mode = "bicubic"), 0, 1)
    encoded = vae_encode(vae, enlarged, rng = rng, posterior = "mode")
    # ImageSR uses the FLUX VAE scale without its latent shift.
    latent = tensor::mul(encoded, 0.3611)
    restored = sample(latent, sigmas, predict = predict, method = "euler", rng = rng)
    decoded = vae_decode(vae, tensor::div(restored, 0.3611), dtype = "f32")

    wx = boundary_window(window, col, cols)
    wy = boundary_window(window, row, geometry.rows)
    weight = tensor::mul(wx, tensor::reshape(wy, [1, 1024]))
    x = left * geometry.factor
    y = top * geometry.factor
    pad = [x, geometry.width * geometry.factor - x - 1024, y, geometry.height * geometry.factor - y - 1024]
    return {
        pixels = tensor::add(state.pixels, tensor::pad(tensor::mul(decoded, weight), pad)),
        weights = tensor::add(state.weights, tensor::pad(weight, pad))
    }
}

fn main() {
    factor = if upscale_4x { 4 } else { upscale_factor }
    side = math::ceil_div(1024, factor)
    timestep = calibrated_timestep(factor, creativity)
    dit = load_dit(dit_path, attn_type = "flash")
    vae = load_vae(vae_path, family = "flux")
    input = image::to_f32(image::load(input_path), channels = 3)
    shape = tensor::shape(input)
    stride = math::floor(3 * side / 4)
    padded_x = tensor::index_select(input, axis = 0, indices = pad_indices(shape[0], side))
    pixels = tensor::index_select(padded_x, axis = 1, indices = pad_indices(shape[1], side))
    padded = tensor::shape(pixels)
    width = padded[0]
    height = padded[1]
    cols = 1 + math::ceil_div(width - side, stride)
    rows = 1 + math::ceil_div(height - side, stride)
    geometry = {width = width, height = height, cols = cols, rows = rows, side = side, stride = stride, factor = factor}
    initial = {pixels = tensor::zeros([width * factor, height * factor, 3, 1]), weights = tensor::zeros([width * factor, height * factor])}
    tiles = tensor::to_list(tensor::arange(0, cols * rows))
    sum = fold(tiles, initial, process = upscale_tile, pixels = pixels, geometry = geometry, predict = predictor(dit, {}),
               vae = vae, rng = make_rng("cuda", seed = 42), sigmas = tensor::vector([timestep, 0.0]), window = hann_window())
    cropped = tensor::crop(tensor::div(sum.pixels, sum.weights), axes = [0, 1], start = [0, 0], size = [shape[0] * factor, shape[1] * factor])
    output = image::to_u8(cropped)
    saved_path = image::save(output_path, output)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"krea2/krea2-raw-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/krea2.md — Krea2

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Krea-2-Raw-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/krea2-raw-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'krea2.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "krea2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "krea2", params_backend = "cpu")
    vae = load_vae(vae_path, family = "krea2", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"krea2/krea2-turbo-identity-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/krea2.md — Krea2 Turbo Identity Edit

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/krea2_turbo_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3-VL-4B-Instruct-mmproj-BF16.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths","min":1}
    lora_paths = ["models/loras/krea2/krea2_identity_edit_v1_1.safetensors"]
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = [1.0]

    # @input {"type":"image","label":"References (optional scene first, subject last)","list":true,"min":1,"max":2}
    reference_paths = ["assets/photomaker_examples/newton_man/newton_1.jpg"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/krea2-turbo-identity-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt (keep the image markers)"}
    prompt = "<image:subject>Show this person in a navy coat reading a newspaper on a park bench in autumn."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Vision longest side","min":32,"step":32}
    grounding_px = 768
    # @input {"type":"integer","label":"Steps","min":1}
    steps = 8
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "simple"
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn positive_extent(value) {
    return -math::min(-1, -math::round(value))
}

fn prepare_vision(image, longest_side) {
    shape = tensor::shape(image)
    long_edge = shape[0] + shape[1] - math::min(shape[0], shape[1])
    scale = math::min(longest_side, long_edge) / long_edge
    size = [positive_extent(shape[0] * scale), positive_extent(shape[1] * scale)]
    return tensor::interpolate(image, size = size, mode = "bilinear", antialias = true)
}

fn encode_reference(image, vae, rng, width, height) {
    shape = tensor::shape(image)
    crop_width = math::min(shape[0], positive_extent(shape[1] * width / height))
    crop_height = math::min(shape[1], positive_extent(shape[0] * height / width))
    x = math::floor((shape[0] - crop_width) / 2)
    y = math::floor((shape[1] - crop_height) / 2)
    cropped = tensor::crop(image, axes = [0, 1], start = [x, y], size = [crop_width, crop_height])
    pixels = tensor::interpolate(cropped, size = [width, height], mode = "bicubic", antialias = true)
    return vae_to_dit_latents(vae, vae_encode(vae, tensor::clamp(pixels, 0.0, 1.0), rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "krea2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "krea2", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "krea2", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    reference_latents = map(references, process = encode_reference, vae = vae, rng = encode_rng, width = width, height = height)
    vision_images = map(references, process = prepare_vision, longest_side = grounding_px)
    condition = encode_prompt(text, prompt, width = width, height = height,
        image_bindings = {scene = vision_images[0], subject = vision_images[-1]})
    predict = predictor(model, condition, ref_latents = reference_latents,
        ref_index_mode = "increase", force_ref_timestep_zero = false)

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"krea2/krea2-turbo-style-reference.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/krea2.md — Krea2 Turbo Style Reference

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/krea2_turbo_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3-VL-4B-Instruct-mmproj-BF16.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths","min":1}
    lora_paths = ["models/loras/krea2/krea2_style_reference.safetensors"]
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = [1.0]

    # @input {"type":"image","label":"Reference images","list":true,"min":1,"max":2}
    reference_paths = ["assets/lens/example.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/krea2-turbo-style-reference_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a white yeti with horns reading a book that is titled \"Ostris + Krea2 Style Reference\""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 8
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn encode_reference(input, vae, rng) {
    shape = tensor::shape(input)
    area = shape[0] * shape[1]
    ratio = math::min(area, 1024 * 1024) / area
    scale = fold(tensor::to_list(tensor::arange(0, 32)), 1.0, process = sqrt_step, value = ratio)
    factor = 16
    rounded = [math::round(shape[0] * scale / factor) * factor, math::round(shape[1] * scale / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    pixels = tensor::interpolate(input, size = size, mode = "bilinear", antialias = true)
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "krea2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "krea2", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "krea2", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    reference_latents = map(references, process = encode_reference, vae = vae, rng = encode_rng)
    condition = encode_prompt(text, prompt, width = width, height = height, media = references)
    predict = predictor(model, condition, ref_latents = reference_latents,
        ref_index_mode = "increase", force_ref_timestep_zero = true)

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"krea2/krea2-turbo-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/krea2.md — Krea2 Turbo

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/krea2_turbo_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/krea2-turbo-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'krea2.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 8
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "krea2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "krea2", params_backend = "cpu")
    vae = load_vae(vae_path, family = "krea2", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"lcm/lcm-lora-sd1-5.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/lcm.md — LCM-LoRA with SD 1.5

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/v1-5-pruned-emaonly.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = ["models/loras/lcm-lora-sdv1-5.safetensors"]
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = [1.0]

    # @output {"label":"Output image"}
    output_path = "output/lcm-lora-sd1-5_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler_a"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    base_model = load_unet(model_path, family = "sd1")
    text = load_text_encoder(model_path, family = "sd1")
    vae = load_vae(model_path, family = "sd1")

    model = apply_loras(base_model, load_loras(lora_paths), weights = lora_strengths)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"lens/lens-turbo-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/lens.md — Lens Turbo

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/lens_turbo_bf16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gpt-oss-20b-UD-Q8_K_XL.gguf"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer_gpt_oss.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/lens-turbo-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A crystal dragon soaring through an aurora borealis sky, its entire body made of transparent faceted crystal refracting the green and purple aurora light into rainbow spectra, ice particles trailing from its wings, high fantasy digital art"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "lens")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "lens", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "lens")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"lens/lens-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/lens.md — Lens

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/lens_bf16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gpt-oss-20b-UD-Q8_K_XL.gguf"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer_gpt_oss.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/lens-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A crystal dragon soaring through an aurora borealis sky, its entire body made of transparent faceted crystal refracting the green and purple aurora light into rainbow spectra, ice particles trailing from its wings, high fantasy digital art"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "lens")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "lens", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "lens")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"lingbot_video/lingbot-video-dens-1-3b-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/lingbot_video.md — LingBot-Video T2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/lingbot-video-dens-1.3b.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/lingbot-video-dens-1-3b-txt2video_%05d.avi"

    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "{\"universal_negative\":{\"visual_quality\":[\"low quality\",\"worst quality\",\"blurry\",\"pixelated\",\"jpeg artifacts\",\"low resolution\",\"unstable color\",\"color flicker\",\"underexposed\",\"overexposed\",\"invisible subject\",\"subject hidden in darkness\"],\"artistic_style\":[\"painting\",\"illustration\",\"drawing\",\"cartoon\",\"3d render\",\"cgi\",\"sketch\",\"digital art\"],\"composition_and_content\":[\"text\",\"watermark\",\"signature\",\"logo\",\"subtitles\",\"pillarboxed\",\"side bars\",\"portrait image in landscape frame\"],\"temporal_and_motion_stability\":[\"flickering\",\"jittery\",\"motion blur\",\"temporal inconsistency\",\"warping\",\"morphing\",\"incoherent motion\",\"unnatural movement\",\"static object with sudden jump\",\"frame-to-frame inconsistency\"],\"material_and_structure\":[\"plastic-like glass\",\"unrealistic texture\",\"deformed bottle\",\"liquid freezing improperly\",\"distorted reflections\"]}}"
    # @input {"type":"textarea","label":"Prompt"}
    prompt = "{\"caption\":{\"comprehensive_description\":\"A lovely cat sits comfortably on a soft cushion near a sunlit window, looking calm, gentle, and adorable. The cat has soft fluffy fur, bright expressive eyes, small rounded ears, delicate whiskers, and a relaxed posture. Warm daylight falls across the cat from one side, creating soft highlights on the fur and a cozy glow around the scene. The background is softly blurred, showing hints of a peaceful indoor home environment with warm tones and gentle natural light. The overall atmosphere is cute, tender, serene, and photorealistic, emphasizing the cats charming appearance, soft texture, and affectionate presence.\",\"camera_info\":{\"color\":\"Warm\",\"frame_size\":\"Close Up\",\"shot_type_angle\":\"Eye level\",\"lens_size\":\"Medium Lens\",\"composition\":\"Centered balanced\",\"lighting\":\"Soft light\",\"lighting_type\":\"Daylight\"},\"world_knowledge\":[],\"prominent_elements\":[{\"name\":\"lovely cat\",\"description\":\"A cute and gentle domestic cat with soft fluffy fur, expressive eyes, and a calm relaxed presence.\",\"location\":\"center of the frame\",\"relative_size\":\"large\",\"shape_and_color\":\"Small animal body with rounded face, triangular ears, bright eyes, and soft fur in warm natural tones\",\"texture\":\"soft, fluffy, silky\",\"appearance_details\":\"The cat has clean well-groomed fur, delicate whiskers, small ears, a cute nose, and bright attentive eyes. Its expression appears calm, affectionate, and slightly curious.\",\"relationship\":\"Acts as the main subject and emotional focal point of the scene.\",\"orientation\":\"facing the camera\",\"pose\":\"sitting comfortably with a relaxed posture\",\"expression\":\"gentle, adorable, calm, slightly curious\",\"clothing\":\"\",\"gender\":\"\",\"skin_tone_and_texture\":\"\"},{\"name\":\"cat eyes\",\"description\":\"Bright expressive eyes that give the cat a sweet and affectionate appearance.\",\"location\":\"upper center of the cat face\",\"relative_size\":\"small\",\"shape_and_color\":\"Round almond-like eyes with glossy reflections\",\"texture\":\"clear, glossy, reflective\",\"appearance_details\":\"The eyes catch the soft daylight, creating small natural highlights that make the cat look vivid and alive.\",\"relationship\":\"Enhance the emotional charm and cuteness of the cat.\",\"orientation\":\"looking toward the camera\",\"pose\":\"\",\"expression\":\"soft and attentive\",\"clothing\":\"\",\"gender\":\"\",\"skin_tone_and_texture\":\"\"},{\"name\":\"soft cushion\",\"description\":\"A comfortable cushion or blanket where the cat is resting.\",\"location\":\"bottom portion of the frame\",\"relative_size\":\"medium\",\"shape_and_color\":\"Soft rounded fabric surface in light warm neutral tones\",\"texture\":\"plush, fabric, cozy\",\"appearance_details\":\"The cushion gently supports the cat and adds a comfortable home-like feeling to the scene.\",\"relationship\":\"Provides a cozy resting place for the cat.\",\"orientation\":\"horizontal\",\"pose\":\"\",\"expression\":\"\",\"clothing\":\"\",\"gender\":\"\",\"skin_tone_and_texture\":\"\"},{\"name\":\"sunlit indoor background\",\"description\":\"A softly blurred indoor background with warm daylight and peaceful home atmosphere.\",\"location\":\"behind the cat, filling the upper and side areas of the frame\",\"relative_size\":\"large\",\"shape_and_color\":\"Soft abstract shapes in warm beige, cream, and pale golden tones\",\"texture\":\"soft, blurry, bokeh-like\",\"appearance_details\":\"The background is intentionally out of focus, keeping attention on the cat while creating a cozy and serene mood.\",\"relationship\":\"Provides a warm and gentle environment that supports the cute domestic scene.\",\"orientation\":\"upright\",\"pose\":\"\",\"expression\":\"\",\"clothing\":\"\",\"gender\":\"\",\"skin_tone_and_texture\":\"\",\"is_cluster\":true,\"number_of_objects\":\"numerous\"}]}}"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "lingbot_video", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "lingbot_video", params_backend = "cpu")
    vae = load_vae(vae_path, family = "lingbot_video", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"llada_image/llada-image-turbo-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/llada_image.md — Image editing

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/llada-image-turbo-f16.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/llada-image-turbo-text_encoder-q8_0.gguf"
    # @input {"type":"model","label":"Embeddings connectors","category":"text_encoders"}
    connectors_path = "models/text_encoders/llada-image-turbo-connectors-edit.safetensors"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/llada_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference image"}
    reference_0_path = "input/input.png"
    # @output {"label":"Output image","compare":"reference_0_path"}
    output_path = "output/llada-image-turbo-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change the sign text to 'sd.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "llada_image"
}

fn main() {
    reference_0 = image::load(reference_0_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "llada_image")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, connectors_path = connectors_path, family = "llada_image", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "llada_image")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_0_original = image::to_f32(reference_0, channels = 3)
    reference_0_pixels = tensor::interpolate(reference_0_original, size = [width, height], mode = "bilinear")
    reference_latent_0 = vae_to_dit_latents(vae, vae_encode(vae, reference_0_pixels, rng = encode_rng))

    condition = encode_prompt(text, prompt, width = width, height = height, media = [reference_0_pixels])
    predict = predictor(model, condition, ref_latents = [reference_latent_0], force_ref_timestep_zero = true)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"llada_image/llada-image-turbo-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/llada_image.md — Text to image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/llada-image-turbo-f16.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/llada-image-turbo-text_encoder-q8_0.gguf"
    # @input {"type":"model","label":"Embeddings connectors","category":"text_encoders"}
    connectors_path = "models/text_encoders/llada-image-turbo-connectors.safetensors"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/llada_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/llada-image-turbo-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'llada.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "llada_image"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "llada_image")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, connectors_path = connectors_path, family = "llada_image", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "llada_image")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"longcat_image/longcat-image-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/longcat_image.md — LongCat Image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/LongCat-Image-Q4_K_M.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen2.5-VL-7B-Instruct-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/longcat-image-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'longcat.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "longcat_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "longcat_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "longcat_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ltx2/ltx-2-3-dev-first-last-frame.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ltx2.md — LTX-2.3 dev FLF2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ltx-2.3-22b-dev-UD-Q4_K_M.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gemma-3-12b-it-qat-UD-Q4_K_XL.gguf"
    # @input {"type":"model","label":"Embeddings connectors","category":"text_encoders"}
    connectors_path = "models/text_encoders/ltx-2.3-22b-dev_embeddings_connectors.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ltx-2.3-22b-dev_video_vae.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/ltx-2.3-22b-dev_audio_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/start_image.png"
    # @input {"type":"image","label":"Last frame"}
    last_frame_path = "input/end_image.png"
    # @output {"label":"Output video"}
    output_path = "output/ltx-2-3-dev-first-last-frame_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "glass flower blossom"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1280
    # @input {"type":"integer","label":"Height"}
    height = 736
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "ltx2"
    # @input {"type":"number","label":"Strength","min":0,"max":1}
    strength = 0.75
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 1
}

fn fit_keyframe(input, width, height) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    # DGL if conditions must be known before runtime tensor sizes are available.
    min_growth = math::min(width - crop_width, height - crop_height)
    downscale = math::min(1, -math::min(0, min_growth))
    filters = [{mode = "nearest", antialias = false}, {mode = "lanczos", antialias = true}]
    filter = filters[downscale]
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = filter.mode, antialias = filter.antialias)
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    first_frame = image::load(first_frame_path)
    last_frame = image::load(last_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ltxav", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, connectors_path = connectors_path, family = "ltxav", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "ltxav", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_keyframe(first_frame, width, height), channels = 3), axis = 2)
    last_frame_pixels = tensor::unsqueeze(image::to_f32(fit_keyframe(last_frame, width, height), channels = 3), axis = 2)
    video_shape = tensor::shape(video_base)
    video_mask = tensor::full([video_shape[0], video_shape[1], video_shape[2], 1, 1], 1)
    first_latent = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    video_first = tensor::replace_slice(video_base, first_latent, axis = 2, start = 0)
    mask_first = tensor::index_fill(video_mask, axis = 2, indices = [0], value = 1 - strength)
    last_latent = vae_to_dit_latents(vae, vae_encode(vae, last_frame_pixels, rng = rng))
    tail_mask = tensor::full([video_shape[0], video_shape[1], tensor::shape(last_latent)[2], 1, 1], 1 - strength)
    video_conditioned = tensor::concat([video_first, last_latent], axis = 2)
    mask_conditioned = tensor::concat([mask_first, tail_mask], axis = 2)
    positions = ltx::video_positions(video_first, keyframe_latent_frames = tensor::shape(last_latent)[2], keyframe_frame_index = frames - 1, keyframe_pixel_frames = 1, fps = fps)
    audio_vae = load_audio_vae(audio_vae_path, family = "ltxav", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_conditioned, tensor::zeros(audio_shape), audio_scale = audio_scale)
    packed_shape = tensor::shape(base)
    full_video_mask = tensor::broadcast_to(mask_conditioned, tensor::shape(video_conditioned))
    packed_mask = tensor::concat([full_video_mask, tensor::full([packed_shape[0], packed_shape[1], packed_shape[2], packed_shape[3] - video_shape[3], 1], 1)], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, audio_length = audio_shape[1], fps = fps, video_positions = positions)
    neg = predictor(model, negative, audio_length = audio_shape[1], fps = fps, video_positions = positions)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng, base = base, denoise_mask = packed_mask, mask_input = true)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ltx2/ltx-2-3-dev-img2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ltx2.md — LTX-2.3 dev I2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ltx-2.3-22b-dev-UD-Q4_K_M.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gemma-3-12b-it-qat-UD-Q4_K_XL.gguf"
    # @input {"type":"model","label":"Embeddings connectors","category":"text_encoders"}
    connectors_path = "models/text_encoders/ltx-2.3-22b-dev_embeddings_connectors.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ltx-2.3-22b-dev_video_vae.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/ltx-2.3-22b-dev_audio_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/ernie_image/turbo_example.png"
    # @output {"label":"Output video"}
    output_path = "output/ltx-2-3-dev-img2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1280
    # @input {"type":"integer","label":"Height"}
    height = 736
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "ltx2"
    # @input {"type":"number","label":"Strength","min":0,"max":1}
    strength = 0.75
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 1
}

fn fit_keyframe(input, width, height) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    # DGL if conditions must be known before runtime tensor sizes are available.
    min_growth = math::min(width - crop_width, height - crop_height)
    downscale = math::min(1, -math::min(0, min_growth))
    filters = [{mode = "nearest", antialias = false}, {mode = "lanczos", antialias = true}]
    filter = filters[downscale]
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = filter.mode, antialias = filter.antialias)
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ltxav", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, connectors_path = connectors_path, family = "ltxav", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "ltxav", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_keyframe(first_frame, width, height), channels = 3), axis = 2)
    video_shape = tensor::shape(video_base)
    video_mask = tensor::full([video_shape[0], video_shape[1], video_shape[2], 1, 1], 1)
    first_latent = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    video_conditioned = tensor::replace_slice(video_base, first_latent, axis = 2, start = 0)
    mask_conditioned = tensor::index_fill(video_mask, axis = 2, indices = [0], value = 1 - strength)
    audio_vae = load_audio_vae(audio_vae_path, family = "ltxav", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_conditioned, tensor::zeros(audio_shape), audio_scale = audio_scale)
    packed_shape = tensor::shape(base)
    full_video_mask = tensor::broadcast_to(mask_conditioned, tensor::shape(video_conditioned))
    packed_mask = tensor::concat([full_video_mask, tensor::full([packed_shape[0], packed_shape[1], packed_shape[2], packed_shape[3] - video_shape[3], 1], 1)], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, audio_length = audio_shape[1], fps = fps)
    neg = predictor(model, negative, audio_length = audio_shape[1], fps = fps)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng, base = base, denoise_mask = packed_mask, mask_input = true)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ltx2/ltx-2-3-dev-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ltx2.md — LTX-2.3 dev T2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ltx-2.3-22b-dev-UD-Q4_K_M.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gemma-3-12b-it-qat-UD-Q4_K_XL.gguf"
    # @input {"type":"model","label":"Embeddings connectors","category":"text_encoders"}
    connectors_path = "models/text_encoders/ltx-2.3-22b-dev_embeddings_connectors.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ltx-2.3-22b-dev_video_vae.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/ltx-2.3-22b-dev_audio_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/ltx-2-3-dev-txt2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "worst quality, low quality, blurry, distorted, artifacts"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1280
    # @input {"type":"integer","label":"Height"}
    height = 736
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "ltx2"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 1
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ltxav", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, connectors_path = connectors_path, family = "ltxav", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "ltxav", params_backend = "cpu")

    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    audio_vae = load_audio_vae(audio_vae_path, family = "ltxav", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, audio_length = audio_shape[1], fps = fps)
    neg = predictor(model, negative, audio_length = audio_shape[1], fps = fps)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ltx2/ltx-2-3-spatial-upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ltx2.md — LTX-2.3 spatial latent upscale

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ltx-2.3-22b-dev-UD-Q4_K_M.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gemma-3-12b-it-qat-UD-Q4_K_XL.gguf"
    # @input {"type":"model","label":"Embeddings connectors","category":"text_encoders"}
    connectors_path = "models/text_encoders/ltx-2.3-22b-dev_embeddings_connectors.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ltx-2.3-22b-dev_video_vae.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/ltx-2.3-22b-dev_audio_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"text","label":"Latent upscaler"}
    hires_model_path = "models/latent_upscale_models/ltx-2.3-spatial-upscaler-x2-1.1.safetensors"

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/ernie_image/turbo_example.png"
    # @output {"label":"Output video"}
    output_path = "output/ltx-2-3-spatial-upscale_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 640
    # @input {"type":"integer","label":"Height"}
    height = 352
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "ltx2"
    # @input {"type":"number","label":"Strength","min":0,"max":1}
    strength = 0.75
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 1

    # @input {"type":"integer","label":"Hires steps","min":1}
    hires_steps = 4
    # @input {"type":"integer","label":"Hires scheduler steps","min":1}
    hires_scheduler_steps = 5
    # @input {"type":"number","label":"Hires VAE scale"}
    hires_vae_scale = 32
}

fn fit_keyframe(input, width, height) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    # DGL if conditions must be known before runtime tensor sizes are available.
    min_growth = math::min(width - crop_width, height - crop_height)
    downscale = math::min(1, -math::min(0, min_growth))
    filters = [{mode = "nearest", antialias = false}, {mode = "lanczos", antialias = true}]
    filter = filters[downscale]
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = filter.mode, antialias = filter.antialias)
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ltxav", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, connectors_path = connectors_path, family = "ltxav", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "ltxav", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_keyframe(first_frame, width, height), channels = 3), axis = 2)
    video_shape = tensor::shape(video_base)
    video_mask = tensor::full([video_shape[0], video_shape[1], video_shape[2], 1, 1], 1)
    first_latent = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    video_conditioned = tensor::replace_slice(video_base, first_latent, axis = 2, start = 0)
    mask_conditioned = tensor::index_fill(video_mask, axis = 2, indices = [0], value = 1 - strength)
    audio_vae = load_audio_vae(audio_vae_path, family = "ltxav", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_conditioned, tensor::zeros(audio_shape), audio_scale = audio_scale)
    packed_shape = tensor::shape(base)
    full_video_mask = tensor::broadcast_to(mask_conditioned, tensor::shape(video_conditioned))
    packed_mask = tensor::concat([full_video_mask, tensor::full([packed_shape[0], packed_shape[1], packed_shape[2], packed_shape[3] - video_shape[3], 1], 1)], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, audio_length = audio_shape[1], fps = fps)
    neg = predictor(model, negative, audio_length = audio_shape[1], fps = fps)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng, base = base, denoise_mask = packed_mask, mask_input = true)
    hires_source = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    hires_upscaler = load_latent_upscaler(hires_model_path, family = "ltxav", params_backend = "cpu")
    hires_upscaled = upscale_latent(hires_upscaler, dit_to_vae_latents(vae, hires_source))
    hires_upscaled_shape = tensor::shape(hires_upscaled)
    hires_video = vae_to_dit_latents(vae, tensor::reshape(hires_upscaled, [hires_upscaled_shape[0], hires_upscaled_shape[1], hires_upscaled_shape[2], hires_upscaled_shape[3], 1]))
    hires_video_shape = tensor::shape(hires_video)
    hires_original_audio = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    hires_width = hires_video_shape[0] * hires_vae_scale
    hires_height = hires_video_shape[1] * hires_vae_scale
    hires_frames = (hires_video_shape[2] - 1) * 8 + 1
    hires_audio_shape = audio_latent_shape(audio_vae, frames = hires_frames, fps = fps)
    hires_audio_retained = math::min(audio_shape[1], hires_audio_shape[1])
    hires_audio = tensor::pad(hires_original_audio[:, :hires_audio_retained], [0, 0, 0, hires_audio_shape[1] - hires_audio_retained])
    hires_video_mask = tensor::full([hires_video_shape[0], hires_video_shape[1], hires_video_shape[2], 1, 1], 1)
    hires_first_pixels = tensor::unsqueeze(image::to_f32(fit_keyframe(first_frame, hires_width, hires_height), channels = 3), axis = 2)
    hires_first_latent = vae_to_dit_latents(vae, vae_encode(vae, hires_first_pixels, rng = rng))
    hires_conditioned = tensor::replace_slice(hires_video, hires_first_latent, axis = 2, start = 0)
    hires_condition_mask = tensor::index_fill(hires_video_mask, axis = 2, indices = [0], value = 0)
    hires_base = pack_av(hires_conditioned, hires_audio, audio_scale = audio_scale)
    hires_packed_shape = tensor::shape(hires_base)
    hires_packed_mask = tensor::concat([tensor::broadcast_to(hires_condition_mask, tensor::shape(hires_conditioned)), tensor::full([hires_packed_shape[0], hires_packed_shape[1], hires_packed_shape[2], hires_packed_shape[3] - hires_video_shape[3], 1], 1)], axis = 3)
    hires_pos = predictor(model, positive, audio_length = hires_audio_shape[1], fps = fps)
    hires_neg = predictor(model, negative, audio_length = hires_audio_shape[1], fps = fps)
    hires_guided = cfg(hires_pos, hires_neg, scale = cfg_scale)
    hires_schedule = make_sigmas(hires_guided, latent = hires_base, steps = hires_scheduler_steps, scheduler = scheduler)
    hires_sigmas = hires_schedule[-(hires_steps + 1):]
    hires_start = add_noise(hires_guided, hires_base, tensor::randn_like(hires_base, rng = rng), sigma = hires_sigmas[0])
    hires_latent = sample(hires_start, hires_sigmas, predict = hires_guided, method = method, rng = rng, base = hires_base, denoise_mask = hires_packed_mask, mask_input = true)
    video_latent = hires_latent[:, :, :hires_video_shape[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(hires_latent, channels = tensor::shape(video_base)[3], audio_shape = hires_audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ltx2/ltx-2-5-dev-img2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ltx2.md — LTX-2.5 dev I2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ltx-2.5-22b-dev-transformer-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gemma4-12b-with-proj-ltx-2.5-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ltx-2.5-video-vae-conv-bf16.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/ltx-2.5-audio-vae-bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/ernie_image/turbo_example.png"
    # @output {"label":"Output video"}
    output_path = "output/ltx-2-5-dev-img2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat blinking slowly, gentle camera push in"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1280
    # @input {"type":"integer","label":"Height"}
    height = 736
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 121
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "ltx2"
    # @input {"type":"number","label":"Strength","min":0,"max":1}
    strength = 0.75
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 1
}

fn fit_keyframe(input, width, height) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    # DGL if conditions must be known before runtime tensor sizes are available.
    min_growth = math::min(width - crop_width, height - crop_height)
    downscale = math::min(1, -math::min(0, min_growth))
    filters = [{mode = "nearest", antialias = false}, {mode = "lanczos", antialias = true}]
    filter = filters[downscale]
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = filter.mode, antialias = filter.antialias)
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ltxav", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ltxav", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "ltxav", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_keyframe(first_frame, width, height), channels = 3), axis = 2)
    video_shape = tensor::shape(video_base)
    video_mask = tensor::full([video_shape[0], video_shape[1], video_shape[2], 1, 1], 1)
    first_latent = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    video_conditioned = tensor::replace_slice(video_base, first_latent, axis = 2, start = 0)
    mask_conditioned = tensor::index_fill(video_mask, axis = 2, indices = [0], value = 1 - strength)
    audio_vae = load_audio_vae(audio_vae_path, family = "ltxav", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_conditioned, tensor::zeros(audio_shape), audio_scale = audio_scale)
    packed_shape = tensor::shape(base)
    full_video_mask = tensor::broadcast_to(mask_conditioned, tensor::shape(video_conditioned))
    packed_mask = tensor::concat([full_video_mask, tensor::full([packed_shape[0], packed_shape[1], packed_shape[2], packed_shape[3] - video_shape[3], 1], 1)], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, audio_length = audio_shape[1], fps = fps)
    neg = predictor(model, negative, audio_length = audio_shape[1], fps = fps)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng, base = base, denoise_mask = packed_mask, mask_input = true)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ltx2/ltx-2-5-dev-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ltx2.md — LTX-2.5 dev T2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ltx-2.5-22b-dev-transformer-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gemma4-12b-with-proj-ltx-2.5-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ltx-2.5-video-vae-conv-bf16.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/ltx-2.5-audio-vae-bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/ltx-2-5-dev-txt2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A wide aerial shot of a red vintage convertible driving along a coastal cliff road at sunset, waves crashing below"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "worst quality, low quality, blurry, distorted, artifacts"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1280
    # @input {"type":"integer","label":"Height"}
    height = 736
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 121
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "ltx2"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 1
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ltxav", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ltxav", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "ltxav", params_backend = "cpu")

    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    audio_vae = load_audio_vae(audio_vae_path, family = "ltxav", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, audio_length = audio_shape[1], fps = fps)
    neg = predictor(model, negative, audio_length = audio_shape[1], fps = fps)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ltx2/ltx-2-5-spatial-upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ltx2.md — LTX-2.5 spatial latent upscale

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ltx-2.5-22b-dev-transformer-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gemma4-12b-with-proj-ltx-2.5-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ltx-2.5-video-vae-conv-bf16.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/ltx-2.5-audio-vae-bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"text","label":"Latent upscaler"}
    hires_model_path = "models/latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors"

    # @output {"label":"Output video"}
    output_path = "output/ltx-2-5-spatial-upscale_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 640
    # @input {"type":"integer","label":"Height"}
    height = 352
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 121
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "ltx2"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 1

    # @input {"type":"integer","label":"Hires steps","min":1}
    hires_steps = 6
    # @input {"type":"integer","label":"Hires scheduler steps","min":1}
    hires_scheduler_steps = 8
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ltxav", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ltxav", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "ltxav", params_backend = "cpu")

    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    audio_vae = load_audio_vae(audio_vae_path, family = "ltxav", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, audio_length = audio_shape[1], fps = fps)
    neg = predictor(model, negative, audio_length = audio_shape[1], fps = fps)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    hires_source = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    hires_upscaler = load_latent_upscaler(hires_model_path, family = "ltxav", params_backend = "cpu")
    hires_upscaled = upscale_latent(hires_upscaler, dit_to_vae_latents(vae, hires_source))
    hires_upscaled_shape = tensor::shape(hires_upscaled)
    hires_video = vae_to_dit_latents(vae, tensor::reshape(hires_upscaled, [hires_upscaled_shape[0], hires_upscaled_shape[1], hires_upscaled_shape[2], hires_upscaled_shape[3], 1]))
    hires_video_shape = tensor::shape(hires_video)
    hires_original_audio = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    hires_frames = (hires_video_shape[2] - 1) * 8 + 1
    hires_audio_shape = audio_latent_shape(audio_vae, frames = hires_frames, fps = fps)
    hires_audio_retained = math::min(audio_shape[1], hires_audio_shape[1])
    hires_audio = tensor::pad(hires_original_audio[:, :hires_audio_retained], [0, 0, 0, hires_audio_shape[1] - hires_audio_retained])
    hires_base = pack_av(hires_video, hires_audio, audio_scale = audio_scale)
    hires_pos = predictor(model, positive, audio_length = hires_audio_shape[1], fps = fps)
    hires_neg = predictor(model, negative, audio_length = hires_audio_shape[1], fps = fps)
    hires_guided = cfg(hires_pos, hires_neg, scale = cfg_scale)
    hires_schedule = make_sigmas(hires_guided, latent = hires_base, steps = hires_scheduler_steps, scheduler = scheduler)
    hires_sigmas = hires_schedule[-(hires_steps + 1):]
    hires_start = add_noise(hires_guided, hires_base, tensor::randn_like(hires_base, rng = rng), sigma = hires_sigmas[0])
    hires_latent = sample(hires_start, hires_sigmas, predict = hires_guided, method = method, rng = rng)
    video_latent = hires_latent[:, :, :hires_video_shape[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(hires_latent, channels = tensor::shape(video_base)[3], audio_shape = hires_audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"mage_flow/mage-flow-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/mage_flow.md — Image editing

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Mage-Flow-Edit.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3-VL-4B-Instruct-mmproj-BF16.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/mage_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/flux/flux1-dev-q8_0.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/mage-flow-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'mage.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn prepare_reference(original, width, height) {
    return tensor::interpolate(original, size = [width, height], mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "mage_flow", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "mage_flow", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "mage_flow", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    positive = encode_prompt(text, prompt, width = width, height = height, media = references)
    negative = encode_prompt(text, negative_prompt, width = width, height = height, media = references)
    pos = predictor(model, positive, ref_latents = reference_latents, ref_index_mode = "increase")
    neg = predictor(model, negative, ref_latents = reference_latents, ref_index_mode = "increase")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"mage_flow/mage-flow-turbo-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/mage_flow.md — Text-to-image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Mage-Flow-Turbo.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-VL-4B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/mage_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/mage-flow-turbo-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'mage.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "mage_flow", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "mage_flow", params_backend = "cpu")
    vae = load_vae(vae_path, family = "mage_flow", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ming_image/ming-image-0-1-design-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ming_image.md — Text-to-image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ming_image_0.1_design_bf16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/ming_image_0.1_ling_mini_2.0_bf16.safetensors"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ming_image_vae_bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/ming-image-0-1-design-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A cheerful orange cat sticker, transparent background"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 12
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ming_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ming_image", params_backend = "cpu", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "ming_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/minimax-h3-av-continuation.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", sha256: e889202c41dafb67b10d67b97f0d8541508036a6090af23425a5c2615d03c47a
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# docs/models/minimax_h3.md — Generate and join two audio/video segments with a
# shared latent overlap.

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video A"}
    output_a_path = "output/minimax-h3-av-continuation-part-a_%05d.avi"
    # @output {"label":"Output video B"}
    output_b_path = "output/minimax-h3-av-continuation-part-b_%05d.avi"
    # @output {"label":"Output video"}
    output_path = "output/minimax-h3-av-continuation_%05d.avi"
    # @output {"label":"Latent A"}
    latent_a_path = "output/minimax-h3-av-continuation-part-a_%05d.npy"

    # @input {"type":"textarea","label":"Prompt A"}
    prompt_a = "A cute American Shorthair silver tabby kitten surfs on a tropical ocean wave, cinematic tracking shot, bright sunlight. Upbeat tropical surf-rock background music with cheerful drums and guitar."
    # @input {"type":"textarea","label":"Prompt B"}
    prompt_b = "The same kitten rides the wave toward the beach at sunset, spray in golden light, smooth motion. The surf-rock music continues seamlessly."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 864
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 56

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 4

    # Maximum overlap in decoded frames. Zero generates two independent clips.
    # @input {"type":"integer","label":"Overlap frames"}
    overlap_frames = 22
}

fn aligned_overlap(frame_count, requested) {
    # Five video latents decode to 17 frames, with a final two-latent block
    # producing five frames. A tail of 5 + 17k frames starts on a block boundary.
    limit = math::min(requested, math::floor(frame_count / 2))
    aligned = 5 + 17 * math::floor((limit - 5) / 17)
    return aligned - math::min(aligned, 0)
}

# Audio is already scaled in the diffusion latent. The same packing also
# preserves the per-stream mask positions, with ones in unused padding.
fn pack_av(video, audio, pad_value) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(audio, [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count], value = pad_value)
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::reshape(flat[:math::product(audio_shape)], audio_shape)
}

fn continuation_input(latent, video_shape, audio_shape, video_overlap, audio_overlap) {
    video_start = video_shape[2] - video_overlap
    audio_start = audio_shape[0] - audio_overlap
    video_tail = latent[:, :, video_start:, :video_shape[3]]
    audio = unpack_audio(latent, video_shape[3], audio_shape)
    audio_tail = audio[audio_start:, :, :, :]

    video_pad = [0, 0, 0, 0, 0, video_start]
    audio_pad = [0, audio_start]
    video_base = tensor::pad(video_tail, video_pad)
    audio_base = tensor::pad(audio_tail, audio_pad)
    video_mask = tensor::pad(tensor::zeros_like(video_tail), video_pad, value = 1)
    audio_mask = tensor::pad(tensor::zeros_like(audio_tail), audio_pad, value = 1)
    return {base = pack_av(video_base, audio_base, 0), mask = pack_av(video_mask, audio_mask, 1)}
}

fn segment_media(decoded_frames, sound, fps, trim_frames) {
    frames_kept = tensor::shape(decoded_frames)[3] - trim_frames
    sample_start = math::floor(trim_frames * sound.sample_rate / fps)
    sample_count = math::floor(frames_kept * sound.sample_rate / fps)
    return {
        video = {frames = decoded_frames[:, :, :, trim_frames:], fps_num = fps, fps_den = 1},
        audio = {samples = sound.samples[:, sample_start:sample_start + sample_count], sample_rate = sound.sample_rate}
    }
}

fn save_segment(path, vae, audio_vae, latent, channels, audio_shape, audio_scale, fps, trim_frames) {
    video_latent = dit_to_vae_latents(vae, latent[:, :, :, :channels])
    decoded_frames = vae_decode(vae, video_latent, tiling = tiling(tile_size_w = 256, tile_size_h = 256))
    audio_latent = tensor::div(unpack_audio(latent, channels, audio_shape), audio_scale)
    sound = audio_vae_decode(audio_vae, audio_latent)
    media = segment_media(decoded_frames, sound, fps, trim_frames)
    saved_path = video::save(path, media.video, audio = media.audio)
    return {video = media.video, audio = media.audio, path = saved_path}
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")

    fps = 24
    requested_frames = 5 + (frames - math::min(frames, 5))
    video_shape = latent_shape(vae, width = width, height = height, frames = requested_frames)
    video_length = video_shape[2]
    frame_count = 4 * video_length - 3 * math::ceil_div(video_length, 5)
    # Round up at 40 audio latents per second so the decoded track can be cut
    # to the exact video duration even when it ends between audio latents.
    audio_length = math::ceil_div(frame_count * 40, fps)
    audio_shape = [audio_length, 2, 32, 1]
    trim_frames = aligned_overlap(frame_count, overlap_frames)
    video_overlap = math::ceil_div(trim_frames * 5, 17)
    audio_overlap = math::ceil_div(trim_frames * 40, fps)

    condition_a = encode_prompt(text, prompt_a, width = width, height = height)
    predict_a = predictor(model, condition_a, audio_length = audio_length)
    base_a = pack_av(tensor::zeros(video_shape), tensor::zeros(audio_shape), 0)
    sigmas_a = make_sigmas(predict_a, latent = base_a, steps = steps, scheduler = scheduler)
    rng_a = make_rng(rng_type, seed = seed)
    start_a = add_noise(predict_a, base_a, tensor::randn_like(base_a, rng = rng_a), sigma = sigmas_a[0])
    latent_a = sample(start_a, sigmas_a, predict = predict_a, method = method, rng = rng_a)
    saved_latent_a = tensor::save(latent_a_path, latent_a)
    part_a = save_segment(output_a_path, vae, audio_vae, latent_a, video_shape[3], audio_shape, audio_scale, fps, 0)

    continuation = continuation_input(latent_a, video_shape, audio_shape, video_overlap, audio_overlap)
    condition_b = encode_prompt(text, prompt_b, width = width, height = height)
    predict_b = predictor(model, condition_b, audio_length = audio_length)
    sigmas_b = make_sigmas(predict_b, latent = continuation.base, steps = steps, scheduler = scheduler)
    rng_b = make_rng(rng_type, seed = seed + 1)
    start_b = add_noise(predict_b, continuation.base, tensor::randn_like(continuation.base, rng = rng_b), sigma = sigmas_b[0])
    # H3 uses one noise level across each stream. Anchor the denoised prediction
    # so Euler keeps the carried input at the current noise level until sigma zero.
    latent_b = sample(start_b, sigmas_b, predict = predict_b, method = method, rng = rng_b,
                      base = continuation.base, denoise_mask = continuation.mask)
    part_b = save_segment(output_b_path, vae, audio_vae, latent_b, video_shape[3], audio_shape, audio_scale, fps, trim_frames)

    joined_frames = video::join_windows([part_a.video.frames, part_b.video.frames])
    joined_samples = tensor::concat([part_a.audio.samples, part_b.audio.samples], axis = 1)
    video = {frames = joined_frames, fps_num = fps, fps_den = 1}
    audio = {samples = joined_samples, sample_rate = part_a.audio.sample_rate}
    saved_path = video::save(output_path, video, audio = audio)
    return {output_path = saved_path, output_a_path = part_a.path, output_b_path = part_b.path, latent_a_path = saved_latent_a}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/minimax-h3-first-last-frame.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", sha256: e889202c41dafb67b10d67b97f0d8541508036a6090af23425a5c2615d03c47a
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# docs/models/minimax_h3.md — First/last-frame conditioning

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/ernie_image/turbo_example.png"
    # @output {"label":"Output video"}
    output_path = "output/minimax-h3-first-last-frame_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 864
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 56
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 4
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn h3_reference_noise(latent, seed) {
    rng = make_rng("cuda", seed = seed)
    return tensor::lerp(latent, tensor::randn_like(latent, rng = rng), 0.001)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)
    h3_visual_0_raw = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    h3_visual_0 = h3_reference_noise(h3_visual_0_raw, seed)

    condition = encode_prompt(text, prompt, width = width, height = height, media = [first_frame_pixels[:, :, 0]])
    predict = predictor(model, condition, audio_length = audio_shape[0], ref_latents = [h3_visual_0], keyframe_indices = [0])
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/minimax-h3-latent-hires.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", sha256: e889202c41dafb67b10d67b97f0d8541508036a6090af23425a5c2615d03c47a
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# docs/models/minimax_h3.md — Latent hires second pass (two-stage sampling)

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/minimax-h3-latent-hires_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 864
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 56
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 4

    # @input {"type":"integer","label":"Hires target width"}
    hires_target_width = 1216
    # @input {"type":"integer","label":"Hires target height"}
    hires_target_height = 672
    # @input {"type":"number","label":"Hires VAE scale"}
    hires_vae_scale = 16
    # @input {"type":"integer","label":"Hires steps","min":1}
    hires_steps = 4
    # @input {"type":"integer","label":"Hires scheduler steps","min":1}
    hires_scheduler_steps = 9
    # @input {"type":"text","label":"Hires mode"}
    hires_mode = "bicubic"
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", attn_type = "flash", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")

    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, audio_length = audio_shape[0])
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    hires_source = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    hires_video = tensor::interpolate(hires_source, size = [math::floor(hires_target_width / hires_vae_scale), math::floor(hires_target_height / hires_vae_scale)], mode = hires_mode)
    hires_video_shape = tensor::shape(hires_video)
    hires_original_audio = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    hires_base = pack_av(hires_video, hires_original_audio, audio_scale = audio_scale)
    hires_schedule = make_sigmas(predict, latent = hires_base, steps = hires_scheduler_steps, scheduler = scheduler)
    hires_sigmas = hires_schedule[-(hires_steps + 1):]
    hires_start = add_noise(predict, hires_base, tensor::randn_like(hires_base, rng = rng), sigma = hires_sigmas[0])
    hires_latent = sample(hires_start, hires_sigmas, predict = predict, method = method, rng = rng)
    video_latent = hires_latent[:, :, :hires_video_shape[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(hires_latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/minimax-h3-learned-hires.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", sha256: e889202c41dafb67b10d67b97f0d8541508036a6090af23425a5c2615d03c47a
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# model-source: path: "models/latent_upscale_models/h3-latent-upscaler-3d.safetensors", url: "https://huggingface.co/LBH-123-AI/Minimax_h3_latent_Upscaler/resolve/ac1ced10fad08fc720546129b2470cbc1d9979dc/minimax_h3_latent_upscaler_3d_conv_v1/minimax_h3_latent_upscaler_3d_conv_v1_bf16.safetensors", sha256: 4f57821f5837f32f7142b67d815606dbd7550f194e5c769f7d6c3f83b146a5e6
# docs/models/minimax_h3.md — Latent hires second pass (two-stage sampling)

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"text","label":"Latent upscaler"}
    hires_model_path = "models/latent_upscale_models/h3-latent-upscaler-3d.safetensors"

    # @output {"label":"Output video"}
    output_path = "output/minimax-h3-learned-hires_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 864
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 56
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 4

    # @input {"type":"integer","label":"Hires target width"}
    hires_target_width = 1216
    # @input {"type":"integer","label":"Hires target height"}
    hires_target_height = 672
    # @input {"type":"number","label":"Hires VAE scale"}
    hires_vae_scale = 16
    # @input {"type":"integer","label":"Hires steps","min":1}
    hires_steps = 4
    # @input {"type":"integer","label":"Hires scheduler steps","min":1}
    hires_scheduler_steps = 9
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")

    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, audio_length = audio_shape[0])
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    hires_source = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    hires_upscaler = load_latent_upscaler(hires_model_path, family = "minimax_h3", params_backend = "cpu")
    hires_upscaled = upscale_latent(hires_upscaler, hires_source, width = math::floor(hires_target_width / hires_vae_scale), height = math::floor(hires_target_height / hires_vae_scale))
    hires_upscaled_shape = tensor::shape(hires_upscaled)
    hires_video = tensor::reshape(hires_upscaled, [hires_upscaled_shape[0], hires_upscaled_shape[1], hires_upscaled_shape[2], hires_upscaled_shape[3], 1])
    hires_video_shape = tensor::shape(hires_video)
    hires_original_audio = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    hires_base = pack_av(hires_video, hires_original_audio, audio_scale = audio_scale)
    hires_schedule = make_sigmas(predict, latent = hires_base, steps = hires_scheduler_steps, scheduler = scheduler)
    hires_sigmas = hires_schedule[-(hires_steps + 1):]
    hires_start = add_noise(predict, hires_base, tensor::randn_like(hires_base, rng = rng), sigma = hires_sigmas[0])
    hires_latent = sample(hires_start, hires_sigmas, predict = predict, method = method, rng = rng)
    video_latent = hires_latent[:, :, :hires_video_shape[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(hires_latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/minimax-h3-reference-guides.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors", sha256: 9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# docs/models/minimax_h3.md — Reference with frame-indexed guides

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference image"}
    reference_path = "input/ernie_image/turbo_example.png"
    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/start_image.png"
    # @input {"type":"image","label":"Last frame"}
    last_frame_path = "input/end_image.png"
    # @input {"type":"audio","label":"Guide audio"}
    guide_audio_path = "input/dialogue.wav"
    # @input {"type":"integer","label":"Guide audio frame"}
    guide_audio_frame = 24
    # @output {"label":"Generated video"}
    output_path = "output/minimax-h3-reference-guides_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "The cat from <Picture 1> looks at the camera, meows, then walks toward the beach."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 864
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 56
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 4
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn h3_reference_noise(latent, seed) {
    rng = make_rng("cuda", seed = seed)
    return tensor::lerp(latent, tensor::randn_like(latent, rng = rng), 0.001)
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn guide_pixels(image, width, height) {
    pixels = image::to_f32(image, channels = 3)
    shape = tensor::shape(pixels)
    crop_width = math::min(shape[0], math::floor(shape[1] * width / height))
    crop_height = math::min(shape[1], math::floor(shape[0] * height / width))
    start = [math::floor((shape[0] - crop_width) / 2), math::floor((shape[1] - crop_height) / 2)]
    cropped = tensor::crop(pixels, axes = [0, 1], start = start, size = [crop_width, crop_height])
    return tensor::unsqueeze(tensor::interpolate(cropped, size = [width, height], axes = [0, 1], mode = "lanczos"), axis = 2)
}

fn main() {
    reference = image::load(reference_path)
    first_frame = image::load(first_frame_path)
    last_frame = image::load(last_frame_path)
    guide_sound = audio::load(guide_audio_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    # latent_shape rounds the frame count up to 5 + 17k.
    aligned_frames = math::ceil_div(frames - 5, 17) * 17 + 5
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = aligned_frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)

    first_guide = h3_reference_noise(vae_to_dit_latents(vae, vae_encode(vae, guide_pixels(first_frame, width, height), rng = rng)), seed)
    last_guide = h3_reference_noise(vae_to_dit_latents(vae, vae_encode(vae, guide_pixels(last_frame, width, height), rng = rng)), seed)

    # The model places 5 audio latents per 3 output frames. Keep the part that fits after the anchor frame.
    guide_audio_full = audio_vae_encode(audio_vae, guide_sound.samples, sample_rate = guide_sound.sample_rate)
    guide_audio = guide_audio_full[:audio_shape[0] - math::ceil_div(guide_audio_frame * 5, 3)]

    reference_original = image::to_f32(reference, channels = 3)
    reference_area = math::min(width * height, tensor::shape(reference_original)[0] * tensor::shape(reference_original)[1])
    reference_pixels = fit_reference_area(reference_original, reference_area, 32, mode = "bilinear")
    reference_latent = h3_reference_noise(vae_to_dit_latents(vae, vae_encode(vae, reference_pixels, rng = rng)), seed)

    condition = encode_prompt(text, prompt, width = width, height = height, media = [{image = reference_pixels}])
    predict = predictor(model, condition, audio_length = audio_shape[0],
        ref_latents = [first_guide, last_guide, reference_latent], ref_audios = [guide_audio],
        reference_blocks = [
            {kind = "video", video = 0, frame_index = 0},
            {kind = "video", video = 1, frame_index = aligned_frames - 1},
            {kind = "audio", audio = 0, frame_index = guide_audio_frame},
            {kind = "image", video = 2}
        ])
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/minimax-h3-reference-to-av.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors", sha256: 9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# docs/models/minimax_h3.md — Reference-to-audio-video conditioning

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Pictures","list":true,"min":1,"max":9}
    image_paths = ["input/ernie_image/turbo_example.png"]
    # @input {"type":"video","label":"Videos","list":true,"max":3}
    video_paths = []
    # @input {"type":"checkbox","label":"Use video soundtracks"}
    video_audio = true
    # @input {"type":"audio","label":"Audio","list":true,"max":3}
    audio_paths = []
    # @output {"label":"Output video"}
    output_path = "output/minimax-h3-reference-to-av_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "Use the cat from <Picture 1> as the main character. Keep the cat's appearance, fur color, facial features, and identity consistent with the reference image. Create a 2-second cinematic video: start with an extreme close-up shot of the cat's face, focusing on its cute expression and detailed fur texture. The camera slowly rotates around the cat's head, creating a dynamic reveal. Then smoothly pull back and zoom out to reveal the full scene: the cat is standing confidently on a surfboard, riding ocean waves. Water splashes around the board, sea breeze gently moves the cat's fur, and the cat maintains a cute and fearless expression while surfing. Smooth camera movement, cinematic orbit shot, seamless zoom-out transition, low-angle wide shot, realistic ocean environment, golden sunlight, dynamic waves, high-quality realistic style, natural motion, no distortion, keep the cat's identity unchanged."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 864
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 56
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 4
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn h3_reference_noise(latent, seed) {
    rng = make_rng("cuda", seed = seed)
    return tensor::lerp(latent, tensor::randn_like(latent, rng = rng), 0.001)
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

# Keeps the aspect ratio, scales to `area` and rounds both sides to multiples of `factor`.
fn fit_area(input, axes, area, factor) {
    shape = tensor::shape(input)
    source_width = shape[axes[0]]
    source_height = shape[axes[1]]
    width = positive_sqrt(area * source_width / source_height)
    rounded = [math::round(width / factor) * factor, math::round(width * source_height / source_width / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, axes = axes, mode = "bilinear")
}

fn image_pixels(path, width, height) {
    pixels = image::to_f32(image::load(path), channels = 3)
    shape = tensor::shape(pixels)
    return fit_area(pixels, [0, 1], math::min(width * height, shape[0] * shape[1]), 32)
}

fn load_clip(path, frames, with_audio) {
    return video::load(path, max_frames = frames, fps_num = 24, fps_den = 1, audio = with_audio)
}

# Reference videos use 5 + 17k frames at 24 fps on a 768-pixel short edge, capped at 768x1344 and the source size.
fn clip_pixels(clip) {
    source = clip.video.frames
    shape = tensor::shape(source)
    aligned = math::floor((shape[3] - 5) / 17) * 17 + 5
    short_edge = math::min(shape[1], shape[2])
    long_edge = shape[1] + shape[2] - short_edge
    area = math::min(math::min(math::floor(589824 * long_edge / short_edge), 1032192), shape[1] * shape[2])
    return image::to_f32(fit_area(source[:, :, :, :aligned], [1, 2], area, 32), channels = 3)
}

fn encode_visual(pixels, vae, rng, seed) {
    return h3_reference_noise(vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng)), seed)
}

fn encode_sound(sound, audio_vae) {
    return audio_vae_encode(audio_vae, sound.samples, sample_rate = sound.sample_rate)
}

fn clip_sound(clip) {
    return clip.audio
}

fn load_sound(path) {
    return audio::load(path)
}

fn image_media(pixels) {
    return {image = pixels}
}

fn video_media(pixels) {
    return {video = {frames = pixels, fps_num = 24, fps_den = 1}, stride = 12}
}

fn audio_media(sound) {
    return {audio = sound}
}

fn count_item(total, item) {
    return total + 1
}

fn image_block(index) {
    return {kind = "image", video = index}
}

fn video_block(index, first_video) {
    return {kind = "video", video = first_video + index}
}

fn video_audio_block(index, first_video) {
    return {kind = "video_audio", video = first_video + index, audio = index}
}

fn audio_block(index, first_audio) {
    return {kind = "audio", audio = first_audio + index}
}

# Each video's soundtrack is presented just before the video, as in the C API.
fn add_clip_media(media, index, sounds, videos) {
    return list::concat(list::concat(media, sounds[index:index + 1]), videos[index:index + 1])
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)

    images = map(image_paths, process = image_pixels, width = width, height = height)
    clips = map(video_paths, process = load_clip, frames = frames, with_audio = video_audio)
    videos = map(clips, process = clip_pixels)
    clip_sounds = map(if video_audio { clips } else { clips[:0] }, process = clip_sound)
    sounds = map(audio_paths, process = load_sound)
    image_count = fold(image_paths, 0, process = count_item)
    video_count = fold(video_paths, 0, process = count_item)
    audio_count = fold(audio_paths, 0, process = count_item)

    # Pictures come before videos; video soundtracks come before standalone audio.
    ref_latents = map(list::concat(images, videos), process = encode_visual, vae = vae, rng = rng, seed = seed)
    ref_audios = map(list::concat(clip_sounds, sounds), process = encode_sound, audio_vae = audio_vae)
    video_indices = tensor::to_list(tensor::arange(0, video_count))
    silent_indices = if video_audio { video_indices[:0] } else { video_indices }
    voiced_indices = if video_audio { video_indices } else { video_indices[:0] }
    image_blocks = map(tensor::to_list(tensor::arange(0, image_count)), process = image_block)
    video_blocks = list::concat(map(silent_indices, process = video_block, first_video = image_count),
        map(voiced_indices, process = video_audio_block, first_video = image_count))
    first_audio = if video_audio { video_count } else { 0 }
    audio_blocks = map(tensor::to_list(tensor::arange(0, audio_count)), process = audio_block, first_audio = first_audio)
    reference_blocks = list::concat(list::concat(image_blocks, video_blocks), audio_blocks)

    sound_media = map(clip_sounds, process = audio_media)
    clip_media = map(videos, process = video_media)
    image_media_items = map(images, process = image_media)
    media_start = list::concat(image_media_items, list::concat(sound_media[:0], clip_media[:0]))
    visual_media = fold(video_indices, media_start, process = add_clip_media, sounds = sound_media, videos = clip_media)
    media = list::concat(visual_media, map(sounds, process = audio_media))
    condition = encode_prompt(text, prompt, width = width, height = height, media = media)
    predict = predictor(model, condition, audio_length = audio_shape[0], ref_latents = ref_latents, ref_audios = ref_audios, reference_blocks = reference_blocks)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/minimax-h3-text-to-av.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", sha256: e889202c41dafb67b10d67b97f0d8541508036a6090af23425a5c2615d03c47a
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# docs/models/minimax_h3.md — Text-to-audio-video

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/minimax-h3-text-to-av_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A cute American Shorthair silver tabby kitten surfs on a tropical ocean wave, riding a white surfboard with the clear text 'sd.cpp' on it. Cinematic tracking shot, realistic water, bright sunlight, smooth motion, and consistent character appearance. Add upbeat tropical surf-rock background music with cheerful drums and guitar, synchronized with the kitten's energetic surfing."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 864
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 56
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Audio scale"}
    audio_scale = 4
}

fn pack_av(video, audio, audio_scale) {
    shape = tensor::shape(video)
    count = tensor::numel(audio)
    tail_channels = math::ceil_div(count, shape[0] * shape[1] * shape[2])
    tail_shape = [shape[0], shape[1], shape[2], tail_channels, 1]
    flat = tensor::reshape(tensor::mul(audio, audio_scale), [count])
    padded = tensor::pad(flat, [0, math::product(tail_shape) - count])
    return tensor::concat([video, tensor::reshape(padded, tail_shape)], axis = 3)
}

fn unpack_audio(packed, channels, audio_shape, audio_scale) {
    tail = packed[:, :, :, channels:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    return tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), audio_scale)
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")

    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    base = pack_av(video_base, tensor::zeros(audio_shape), audio_scale = audio_scale)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, audio_length = audio_shape[0])
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    video_latent = latent[:, :, :tensor::shape(video_base)[2], :tensor::shape(video_base)[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    sound_latent = unpack_audio(latent, channels = tensor::shape(video_base)[3], audio_shape = audio_shape, audio_scale = audio_scale)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/pi-h3-text-to-av.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", sha256: e889202c41dafb67b10d67b97f0d8541508036a6090af23425a5c2615d03c47a
# model-source: path: "models/loras/minimax/pi_h3_4step_adapter.safetensors", url: "https://huggingface.co/Lakonik/pi-H3/resolve/dc5e89e06d898f014f705e6b1108fa5b25f3b396/pi_h3_4step_adapter/diffusion_pytorch_model.safetensors", sha256: 2dcdbb193f08755e0efb5f3b07585a988e30eb1c38c25283d30635ccf3d6e07f
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# docs/models/minimax_h3.md — pi-H3 four-step generation

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    # @input {"type":"text","label":"Adapter LoRA"}
    adapter_path = "models/loras/minimax/pi_h3_4step_adapter.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"

    # @output {"label":"Output video"}
    output_path = "output/pi-h3-text-to-av_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A red fox trots through a snowy pine forest. Snow crunches underfoot and birds chirp in the distance."
    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 864
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 56
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24
}

fn main() {
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu", weights_override = adapter_path)
    model = apply_lora(base_model, load_lora(adapter_path), weight = 1.0)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")

    video_shape = latent_shape(vae, width = width, height = height, frames = frames)
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    audio_count = math::product(audio_shape)
    plane_size = video_shape[0] * video_shape[1] * video_shape[2]
    tail_channels = math::ceil_div(audio_count, plane_size)
    tail_shape = [video_shape[0], video_shape[1], video_shape[2], tail_channels, 1]

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, audio_length = audio_shape[0], video_sigma_shift = 12, audio_sigma_shift = 3)
    # Raw sigmas run from 0.96 to 0.96 * 0.6 / (3 + 0.6) before the H3 video shift.
    raw = tensor::vector([0.96, 0.6933333333, 0.4266666667, 0.16, 0.0], dtype = "f32")
    sigmas = tensor::div(tensor::mul(raw, 12), tensor::affine(raw, scale = 11, offset = 1))
    rng = make_rng("cpu", seed = seed)
    video_noise = tensor::randn_like(tensor::zeros(video_shape), rng = rng)
    audio_noise = tensor::randn_like(tensor::zeros([audio_count]), rng = rng)
    # The sampler carries audio latents scaled by video sigma / audio sigma.
    audio_carrier = tensor::mul(audio_noise, 4 - 3 * sigmas[0])
    audio_tail = tensor::pad(audio_carrier, [0, plane_size * tail_channels - audio_count])
    start = tensor::concat([video_noise, tensor::reshape(audio_tail, tail_shape)], axis = 3)
    latent = sample(start, sigmas, predict = predict, method = "euler", rng = rng)

    video_latent = latent[:, :, :video_shape[2], :video_shape[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    tail = latent[:, :, :, video_shape[3]:]
    sound = tensor::reshape(tail, [tensor::numel(tail)])
    sound_latent = tensor::div(tensor::reshape(sound[:audio_count], audio_shape), 4)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio, trim_audio = true)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/pika-h3-flex-fl2va.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors", sha256: e889202c41dafb67b10d67b97f0d8541508036a6090af23425a5c2615d03c47a
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# model-source: path: "models/loras/minimax/pika_h3_flex_fl2va_v1_bf16.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/loras/pika_h3_flex_fl2va_v1_bf16.safetensors", sha256: cc5453aeecd6189468409003fe4cf1b57e52ff3a830a0a154b87decbe07358b7
# docs/models/minimax_h3.md — Pika H3 Flex text and first/last frames

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_fl2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"Pika H3 Flex FL2VA LoRA","category":"loras","list":true,"pair":"lora_strengths","min":1}
    lora_paths = ["models/loras/minimax/pika_h3_flex_fl2va_v1_bf16.safetensors"]
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = [1.0]

    # @input {"type":"image","label":"First frame (optional)","list":true,"max":1}
    first_frame_paths = []
    # @input {"type":"image","label":"Last frame (optional)","list":true,"max":1}
    last_frame_paths = []
    # @output {"label":"Output video"}
    output_path = "output/pika-h3-flex-fl2va_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A silver tabby kitten rides a surfboard across a turquoise wave. The camera follows alongside as the kitten turns toward the beach. Breaking waves and a bright surf guitar fill the soundtrack."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width","min":32,"step":32}
    width = 864
    # @input {"type":"integer","label":"Height","min":32,"step":32}
    height = 480
    # @input {"type":"integer","label":"Frames","min":5,"step":17}
    frames = 56
    fps = 24
}

fn fit_canvas(input, width, height) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    size = tensor::maximum(tensor::vector([crop_width, crop_height], dtype = "i64"), tensor::full([2], 1, dtype = "i64"))
    start = [math::floor((shape[1] - size[0]) / 2), math::floor((shape[2] - size[1]) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = size)
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = "bilinear")
}

fn h3_reference_noise(latent, seed) {
    rng = make_rng("cuda", seed = seed)
    return tensor::lerp(latent, tensor::randn_like(latent, rng = rng), 0.001)
}

fn frame_pixels(path, width, height) {
    frame = fit_canvas(image::load(path), width, height)
    return image::to_f32(frame, channels = 3)
}

fn frame_index(path, index) {
    return index
}

fn encode_frame(pixels, vae, rng, seed) {
    frame = tensor::unsqueeze(pixels, axis = 2)
    return h3_reference_noise(vae_to_dit_latents(vae, vae_encode(vae, frame, rng = rng)), seed)
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_shape = latent_shape(vae, width = width, height = height, frames = frames)
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    tail_channels = math::ceil_div(math::product(audio_shape), video_shape[0] * video_shape[1] * video_shape[2])
    base = tensor::zeros([video_shape[0], video_shape[1], video_shape[2], video_shape[3] + tail_channels, 1])

    media = map(list::concat(first_frame_paths, last_frame_paths), process = frame_pixels, width = width, height = height)
    indices = list::concat(map(first_frame_paths, process = frame_index, index = 0),
        map(last_frame_paths, process = frame_index, index = frames - 1))
    ref_latents = map(media, process = encode_frame, vae = vae, rng = rng, seed = seed)
    condition = encode_prompt(text, prompt, width = width, height = height, media = media)
    predict = predictor(model, condition, audio_length = audio_shape[0], ref_latents = ref_latents, keyframe_indices = indices)
    sigmas = tensor::vector([1.0, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0.0], dtype = "f32")
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = "lcm", rng = rng)

    video_latent = latent[:, :, :video_shape[2], :video_shape[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    tail = latent[:, :, :, video_shape[3]:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    # H3 packs audio at the video/audio shift ratio (12 / 3).
    sound_latent = tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), 4)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio, trim_audio = true)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3/pika-h3-flex-ref2va.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors", sha256: 9255f52b6677845ad238f20dfaafa94727053694127ab7f255c048f0f9365779
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_video_vae_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_video_vae_int8_convrot.safetensors", sha256: 52a2c8c73583c86e4f41cdcce3a6ad0ea562987bc0bf3d60a0cef5f5c8e60c0e
# model-source: path: "models/vae/minimax_h3_audio_vae_fp32.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/vae/minimax_h3_audio_vae_fp32.safetensors", sha256: 8e505d95dd1561d47abd43d4238fd40d9bb1ae9e147ed0a4cba778d76ae4db48
# model-source: path: "models/loras/minimax/pika_h3_flex_ref2va_v1_bf16.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/4b53a35191437de05370da548e59aeabe2a5a09a/loras/pika_h3_flex_ref2va_v1_bf16.safetensors", sha256: de3745ceb7d8d5c20898dd8fa3a05f1c0b00089ccd55297b2a8bab95c766b0e0
# docs/models/minimax_h3.md — Pika H3 Flex multimodal references

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_ref2va_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_video_vae_int8_convrot.safetensors"
    # @input {"type":"model","label":"Audio VAE","category":"vae"}
    audio_vae_path = "models/vae/minimax_h3_audio_vae_fp32.safetensors"
    # @input {"type":"model","label":"Pika H3 Flex Ref2VA LoRA","category":"loras","list":true,"pair":"lora_strengths","min":1}
    lora_paths = ["models/loras/minimax/pika_h3_flex_ref2va_v1_bf16.safetensors"]
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = [1.0]

    # @input {"type":"image","label":"Pictures","list":true,"max":9}
    image_paths = ["assets/ernie_image/turbo_example.png"]
    # @input {"type":"video","label":"Videos","list":true,"max":3}
    video_paths = []
    # @input {"type":"checkbox","label":"Use video soundtracks"}
    video_audio = true
    # @input {"type":"audio","label":"Audio","list":true,"max":3}
    audio_paths = []
    # @output {"label":"Output video"}
    output_path = "output/pika-h3-flex-ref2va_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "The cat from <Picture 1> balances on a surfboard as it glides over a small wave. The camera tracks alongside the board. Water splashes and the cat gives a short meow."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width","min":32,"step":32}
    width = 864
    # @input {"type":"integer","label":"Height","min":32,"step":32}
    height = 480
    # @input {"type":"integer","label":"Frames","min":5,"step":17}
    frames = 56
    fps = 24
}

fn h3_reference_noise(latent, seed) {
    rng = make_rng("cuda", seed = seed)
    return tensor::lerp(latent, tensor::randn_like(latent, rng = rng), 0.001)
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

# Keeps the aspect ratio, scales to `area` and rounds both sides to multiples of `factor`.
fn fit_area(input, axes, area, factor) {
    shape = tensor::shape(input)
    source_width = shape[axes[0]]
    source_height = shape[axes[1]]
    width = positive_sqrt(area * source_width / source_height)
    rounded = [math::round(width / factor) * factor, math::round(width * source_height / source_width / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, axes = axes, mode = "bilinear")
}

fn image_pixels(path, width, height) {
    pixels = image::to_f32(image::load(path), channels = 3)
    shape = tensor::shape(pixels)
    return fit_area(pixels, [0, 1], math::min(width * height, shape[0] * shape[1]), 32)
}

fn load_clip(path, frames, with_audio) {
    return video::load(path, max_frames = frames, fps_num = 24, fps_den = 1, audio = with_audio)
}

# Reference videos use 5 + 17k frames at 24 fps on a 768-pixel short edge, capped at 768x1344 and the source size.
fn clip_pixels(clip) {
    source = clip.video.frames
    shape = tensor::shape(source)
    aligned = math::floor((shape[3] - 5) / 17) * 17 + 5
    short_edge = math::min(shape[1], shape[2])
    long_edge = shape[1] + shape[2] - short_edge
    area = math::min(math::min(math::floor(589824 * long_edge / short_edge), 1032192), shape[1] * shape[2])
    return image::to_f32(fit_area(source[:, :, :, :aligned], [1, 2], area, 32), channels = 3)
}

fn encode_visual(pixels, vae, rng, seed) {
    return h3_reference_noise(vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng)), seed)
}

fn encode_sound(sound, audio_vae) {
    return audio_vae_encode(audio_vae, sound.samples, sample_rate = sound.sample_rate)
}

fn load_sound(path) {
    return audio::load(path)
}

fn image_media(pixels) {
    return {image = pixels}
}

fn video_media(pixels) {
    return {video = {frames = pixels, fps_num = 24, fps_den = 1}, stride = 12}
}

fn audio_media(sound) {
    return {audio = sound}
}

fn count_item(total, item) {
    return total + 1
}

fn image_block(index) {
    return {kind = "image", video = index}
}

fn audio_block(index, first_audio) {
    return {kind = "audio", audio = first_audio + index}
}

# Missing and disabled soundtracks have sample rate zero and consume no audio index.
fn add_clip_media(state, index, clips, videos, first_video) {
    clip = clips[index]
    has_audio = math::min(1, clip.audio.sample_rate)
    video_index = first_video + index
    block = [{kind = "video", video = video_index},
        {kind = "video_audio", video = video_index, audio = state.audio_count}][has_audio]
    media = list::concat(state.media, [audio_media(clip.audio)][:has_audio])
    return {
        media = list::concat(media, [videos[index]]),
        blocks = list::concat(state.blocks, [block]),
        sounds = list::concat(state.sounds, [clip.audio][:has_audio]),
        audio_count = state.audio_count + has_audio
    }
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3", params_backend = "cpu")
    audio_vae = load_audio_vae(audio_vae_path, family = "minimax_h3", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_shape = latent_shape(vae, width = width, height = height, frames = frames)
    audio_shape = audio_latent_shape(audio_vae, frames = frames, fps = fps)
    tail_channels = math::ceil_div(math::product(audio_shape), video_shape[0] * video_shape[1] * video_shape[2])
    base = tensor::zeros([video_shape[0], video_shape[1], video_shape[2], video_shape[3] + tail_channels, 1])

    images = map(image_paths, process = image_pixels, width = width, height = height)
    clips = map(video_paths, process = load_clip, frames = frames, with_audio = video_audio)
    videos = map(clips, process = clip_pixels)
    sounds = map(audio_paths, process = load_sound)
    image_count = fold(image_paths, 0, process = count_item)
    video_count = fold(video_paths, 0, process = count_item)
    audio_count = fold(audio_paths, 0, process = count_item)

    # Pictures come before videos; video soundtracks come before standalone audio.
    image_blocks = map(tensor::to_list(tensor::arange(0, image_count)), process = image_block)
    clip_media = map(videos, process = video_media)
    media_start = list::concat(map(images, process = image_media), clip_media[:0])
    initial = {media = media_start, blocks = image_blocks, sounds = sounds[:0], audio_count = 0}
    refs = fold(tensor::to_list(tensor::arange(0, video_count)), initial, process = add_clip_media,
        clips = clips, videos = clip_media, first_video = image_count)
    audio_blocks = map(tensor::to_list(tensor::arange(0, audio_count)), process = audio_block, first_audio = refs.audio_count)
    reference_blocks = list::concat(refs.blocks, audio_blocks)
    media = list::concat(refs.media, map(sounds, process = audio_media))
    ref_latents = map(list::concat(images, videos), process = encode_visual, vae = vae, rng = rng, seed = seed)
    ref_audios = map(list::concat(refs.sounds, sounds), process = encode_sound, audio_vae = audio_vae)
    condition = encode_prompt(text, prompt, width = width, height = height, media = media)
    predict = predictor(model, condition, audio_length = audio_shape[0], ref_latents = ref_latents, ref_audios = ref_audios, reference_blocks = reference_blocks)
    sigmas = tensor::vector([1.0, 0.972973, 0.923077, 0.8, 0.571429, 0.333333, 0.0], dtype = "f32")
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = "lcm", rng = rng)

    video_latent = latent[:, :, :video_shape[2], :video_shape[3]]
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, video_latent))
    tail = latent[:, :, :, video_shape[3]:]
    flat = tensor::reshape(tail, [tensor::numel(tail)])
    # H3 packs audio at the video/audio shift ratio (12 / 3).
    sound_latent = tensor::div(tensor::reshape(flat[:math::product(audio_shape)], audio_shape), 4)
    audio = audio_vae_decode(audio_vae, sound_latent)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio, trim_audio = true)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3_image/minimax-h3-image-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/bacff39403ac8e4a4cb6e34d5a130455b3da3bf2/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors", sha256: 83eb140f1ff95c068f8a6886e6d3f3d0d4ab2e07bb2fe6d2ef992a51146ee622
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_image_vae_fp16.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/bacff39403ac8e4a4cb6e34d5a130455b3da3bf2/vae/minimax_h3_image_vae_fp16.safetensors", sha256: d80e9c2e5cfc9844869961ff5a58c9a9e52182df6bfb30b26018dd7f348721af
# docs/models/minimax_h3_image.md — Reference-image editing

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_image_vae_fp16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1,"max":16}
    reference_paths = ["input/ernie_image/turbo_example.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/minimax-h3-image-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "Edit <Picture 1>. Put a red scarf on the cat, preserving its face and the background."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    custom_sigmas = [1.0, 0.9675236940383911, 0.8875485062599182, 0.75, 0.5327739119529724, 0.23200887441635132, 0.0]
}

fn h3_image_reference_noise(latent, seed) {
    shape = tensor::shape(latent)
    patches = tensor::zeros([2, 2, shape[-2], math::floor(shape[0] / 2), math::floor(shape[1] / 2)])
    rng = make_rng("cpu", seed = seed)
    noise = tensor::reshape(tensor::permute(tensor::randn_like(patches, rng = rng), [0, 3, 1, 4, 2]), shape)
    return tensor::lerp(latent, noise, 0.001)
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

# Scales the short side into 1024..2048 and rounds both sides to multiples of 32.
fn prepare_reference(original) {
    shape = tensor::shape(original)
    short = math::min(shape[0], shape[1])
    side = math::min(2048, -math::min(-1024, -short))
    return fit_reference_area(original, shape[0] * shape[1] * side * side / (short * short), 32, mode = "lanczos")
}

fn encode_reference(pixels, vae, rng, seed) {
    raw = vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng, tiling = tiling()))
    return h3_image_reference_noise(raw, seed)
}

fn image_block(index) {
    return {kind = "image", video = index}
}

fn count_item(total, item) {
    return total + 1
}

fn main() {
    references = map(reference_paths, process = load_reference)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3_image", attn_type = "flash", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3_image", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    image_base = tensor::zeros(latent_shape(vae, width = width, height = height))
    base = tensor::unsqueeze(image_base, axis = 2)
    reference_pixels = map(references, process = prepare_reference)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng, seed = seed)
    reference_count = fold(references, 0, process = count_item)
    reference_blocks = map(tensor::to_list(tensor::arange(0, reference_count)), process = image_block)

    condition = encode_prompt(text, prompt, width = width, height = height, media = references)
    predict = predictor(model, condition, video_sigma_shift = 1, reference_blocks = reference_blocks, ref_latents = reference_latents, ref_index_mode = "increase")
    sigmas = tensor::vector(custom_sigmas, dtype = "f32")
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent), tiling = tiling())
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minimax_h3_image/minimax-h3-image-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/bacff39403ac8e4a4cb6e34d5a130455b3da3bf2/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors", sha256: 83eb140f1ff95c068f8a6886e6d3f3d0d4ab2e07bb2fe6d2ef992a51146ee622
# model-source: path: "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", url: "https://huggingface.co/leejet/MiniMax-H3-GGUF/resolve/eee1dd2f05b755b28bd1b785925cbfeebfcba9d9/qwen3vl_32b_minimax_h3-Q4_K_M.gguf", sha256: 11e6efe70a57ce7f4838c47bdbd1a1c4b8ce10e2b7747f1b065990b70f4b05fc
# model-source: path: "models/vae/minimax_h3_image_vae_fp16.safetensors", url: "https://huggingface.co/Comfy-Org/MiniMax-H3-Image/resolve/bacff39403ac8e4a4cb6e34d5a130455b3da3bf2/vae/minimax_h3_image_vae_fp16.safetensors", sha256: d80e9c2e5cfc9844869961ff5a58c9a9e52182df6bfb30b26018dd7f348721af
# docs/models/minimax_h3_image.md — Text-to-image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minimax_h3_image_pruned_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_32b_minimax_h3-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/minimax_h3_image_vae_fp16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/minimax-h3-image-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A silver tabby kitten holding a sign reading 'sd.cpp', natural daylight"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    custom_sigmas = [1.0, 0.9675236940383911, 0.8875485062599182, 0.75, 0.5327739119529724, 0.23200887441635132, 0.0]
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minimax_h3_image", attn_type = "flash", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minimax_h3_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "minimax_h3_image", params_backend = "cpu")

    image_base = tensor::zeros(latent_shape(vae, width = width, height = height))
    base = tensor::unsqueeze(image_base, axis = 2)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, video_sigma_shift = 1)
    sigmas = tensor::vector(custom_sigmas, dtype = "f32")
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent), tiling = tiling())
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"minit2i/minit2i-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/minit2i.md — Text to image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/minit2i/diffusion_pytorch_model.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/flan-t5-large/model.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/minit2i-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 100
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "minit2i")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "minit2i", t5_path = text_path)
    base = tensor::zeros([width, height, 3, 1])

    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = zero_out(positive, fields = ["vector"])
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    pixels = tensor::clamp(tensor::affine(latent, scale = 0.5, offset = 0.5), 0, 1)
    image = image::to_u8(pixels)
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"moss_image/moss-image-base-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/moss_image.md — MOSS-Image Base

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/moss_image_base_int8_convrot_attn.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3.5-9B-Q4_K_M.gguf"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer_qwen3.5.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/moss-image-base-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'moss-image.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "moss_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "moss_image", params_backend = "cpu", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "moss_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative, skip_layers = [22])
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"moss_image/moss-image-edit-chinoll.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/moss_image.md — chinoll/Moss-Image-Edit

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/moss_image_sft_int8_convrot_attn.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3.5-9B-Q4_K_M.gguf"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer_qwen3.5.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = ["models/loras/moss/moss-edit-lora.safetensors"]
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = [1.0]

    # @input {"type":"image","label":"Reference image"}
    reference_path = "assets/flux/flux1-dev-q8_0.png"
    # @output {"label":"Output image"}
    output_path = "output/moss-image-edit-chinoll_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'moss.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn encode_reference(path, vae, rng) {
    image = image::to_f32(image::load(path), channels = 3)
    shape = tensor::shape(image)
    long_edge = shape[0] + shape[1] - math::min(shape[0], shape[1])
    scale = math::min(1024, long_edge) / long_edge
    rounded = [math::round(shape[0] * scale / 16) * 16, math::round(shape[1] * scale / 16) * 16]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], 16, dtype = "i64"))
    pixels = tensor::interpolate(image, size = size, mode = "bilinear")
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    base_model = load_dit(model_path, family = "moss_image")
    model = apply_loras(base_model, load_loras(lora_paths), weights = lora_strengths, mode = "auto")
    text = load_text_encoder(text_path, family = "moss_image", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "moss_image")

    encode_rng = make_rng(rng_type, seed = seed)
    references = map([reference_path], process = encode_reference, vae = vae, rng = encode_rng)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, ref_latents = references,
        ref_index_mode = "increase", ref_rope_anchor = "text_start", force_ref_timestep_zero = true)
    neg = predictor(model, negative, ref_latents = references,
        ref_index_mode = "increase", ref_rope_anchor = "text_start", force_ref_timestep_zero = true)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"moss_image/moss-image-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/moss_image.md — MOSS-Image-Edit-HQ

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/moss_image_sft_int8_convrot_attn.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3.5-9B-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3.5-9B-mmproj-BF16.gguf"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer_qwen3.5.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = ["models/loras/moss/armV5-moss-edit-lora.safetensors"]
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = [1.0]

    # @input {"type":"image","label":"Reference image"}
    reference_path = "assets/flux/flux1-dev-q8_0.png"
    # @output {"label":"Output image"}
    output_path = "output/moss-image-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'moss.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn encode_reference(image, vae, rng) {
    shape = tensor::shape(image)
    long_edge = shape[0] + shape[1] - math::min(shape[0], shape[1])
    scale = math::min(1024, long_edge) / long_edge
    rounded = [math::round(shape[0] * scale / 16) * 16, math::round(shape[1] * scale / 16) * 16]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], 16, dtype = "i64"))
    pixels = tensor::interpolate(image, size = size, mode = "bilinear")
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    base_model = load_dit(model_path, family = "moss_image")
    model = apply_loras(base_model, load_loras(lora_paths), weights = lora_strengths, mode = "auto")
    text = load_text_encoder(text_path, family = "moss_image",
        tokenizer = tokenizer_path, vision_path = vision_path)
    vae = load_vae(vae_path, family = "moss_image")

    encode_rng = make_rng(rng_type, seed = seed)
    images = map([reference_path], process = load_reference)
    references = map(images, process = encode_reference, vae = vae, rng = encode_rng)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height, media = images)
    negative = encode_prompt(text, negative_prompt, width = width, height = height, media = images)
    pos = predictor(model, positive, ref_latents = references,
        ref_index_mode = "increase", ref_rope_anchor = "image_start", force_ref_timestep_zero = true)
    neg = predictor(model, negative, ref_latents = references,
        ref_index_mode = "increase", ref_rope_anchor = "image_start", force_ref_timestep_zero = true, skip_layers = [22])
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"moss_image/moss-image-sft-inline-images.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    weights = "models/diffusion_models/MOSS-Image-SFT-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    encoder_path = "models/text_encoders/Qwen3.5-9B-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3.5-9B-mmproj-BF16.gguf"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer_qwen3.5.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Image"}
    image_path = "input/subject.png"
    # @output {"label":"Output image","compare":"image_path"}
    output_path = "output/moss-image-sft-inline-images_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "Draw the subject from <image:subject> in watercolor."
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3
}

fn main() {
    loras = load_loras(lora_paths)
    base_dit = load_dit(weights)
    dit = apply_loras(base_dit, loras, weights = lora_strengths)
    encoder = load_text_encoder(encoder_path, family_from = weights,
        tokenizer = tokenizer_path, vision_path = vision_path)
    vae = load_vae(vae_path, family_from = weights)
    subject = image::load(image_path)
    positive = encode_prompt(encoder, prompt,
        image_bindings = {subject = subject}, width = width, height = height)
    negative = encode_prompt(encoder, negative_prompt, width = width, height = height)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    rng = make_rng("cuda", seed = seed)
    noise = tensor::randn_like(base, rng = rng)
    positive_predictor = predictor(dit, positive)
    negative_predictor = predictor(dit, negative, skip_layers = [22])
    guided = cfg(positive_predictor, negative_predictor, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps)
    start = add_noise(guided, base, noise, sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, rng = rng)
    output = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, output)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"moss_image/moss-image-sft-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/moss_image.md — MOSS-Image SFT

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/moss_image_sft_int8_convrot_attn.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3.5-9B-Q4_K_M.gguf"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer_qwen3.5.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/moss-image-sft-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'moss-image.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "moss_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "moss_image", params_backend = "cpu", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "moss_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative, skip_layers = [22])
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"nucleus_image/nucleus-image-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/nucleus_image.md — Nucleus-Image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Nucleus-Image-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/qwen_image_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/nucleus-image-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'nucleus.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 768
    # @input {"type":"integer","label":"Height"}
    height = 768

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 24
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "nucleus_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "nucleus_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "nucleus_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"ovis_image/ovis-image-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/ovis_image.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/ovis_image-Q4_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/ovis_2.5.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/ovis-image-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "ovis_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "ovis_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "ovis_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"p_h3_image/p-h3-image-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/p_h3_image.md — Image editing

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/p-h3-image_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_4b_bf16.safetensors"
    # @input {"type":"model","label":"Embeddings connectors","category":"text_encoders"}
    connectors_path = "models/text_encoders/p-h3-image_text_connector.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/p-h3-image_vae_bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/source.png", "input/reference.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/p-h3-image-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "Edit <Picture 1>. Give the cat the scarf from <Picture 2>, preserving its face and the background."

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 2912
    # @input {"type":"integer","label":"Height"}
    height = 2912

    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    custom_sigmas = [1.0, 0.9847530126571655, 0.9679049849510193, 0.9516879916191101, 0.9253720045089722, 0.8819230198860168, 0.8100829720497131, 0.5287179946899414, 0.0]
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn prepare_reference(original, width, height) {
    shape = tensor::shape(original)
    return fit_reference_area(original, math::min(width * height, shape[0] * shape[1]), 32, mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn image_block(index) {
    return {kind = "image", video = index}
}

fn count_item(total, item) {
    return total + 1
}

fn main() {
    references = map(reference_paths, process = load_reference)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "p_h3_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, connectors_path = connectors_path, family = "p_h3_image", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "p_h3_image", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    image_base = tensor::zeros(latent_shape(vae, width = width, height = height))
    image_shape = tensor::shape(image_base)
    image_video = tensor::unsqueeze(image_base, axis = 2)
    audio_channels = math::ceil_div(128, image_shape[0] * image_shape[1])
    base = tensor::concat([image_video, tensor::zeros([image_shape[0], image_shape[1], 1, audio_channels, 1])], axis = 3)
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)
    reference_count = fold(references, 0, process = count_item)
    reference_blocks = map(tensor::to_list(tensor::arange(0, reference_count)), process = image_block)

    condition = encode_prompt(text, prompt, width = width, height = height, media = references)
    predict = predictor(model, condition, video_sigma_shift = 1, audio_length = 2, audio_sigma_shift = 1, reference_blocks = reference_blocks, ref_latents = reference_latents, ref_index_mode = "increase")
    sigmas = tensor::vector(custom_sigmas, dtype = "f32")
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, :, :24]))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"p_h3_image/p-h3-image-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/p_h3_image.md — Text-to-image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/p-h3-image_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3vl_4b_bf16.safetensors"
    # @input {"type":"model","label":"Embeddings connectors","category":"text_encoders"}
    connectors_path = "models/text_encoders/p-h3-image_text_connector.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/p-h3-image_vae_bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/p-h3-image-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'p-h3-image.cpp'"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 2912
    # @input {"type":"integer","label":"Height"}
    height = 2912

    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    custom_sigmas = [1.0, 0.9847530126571655, 0.9679049849510193, 0.9516879916191101, 0.9253720045089722, 0.8819230198860168, 0.8100829720497131, 0.5287179946899414, 0.0]
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "p_h3_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, connectors_path = connectors_path, family = "p_h3_image", params_backend = "cpu", projection_path = model_path)
    vae = load_vae(vae_path, family = "p_h3_image", params_backend = "cpu")

    image_base = tensor::zeros(latent_shape(vae, width = width, height = height))
    image_shape = tensor::shape(image_base)
    image_video = tensor::unsqueeze(image_base, axis = 2)
    audio_channels = math::ceil_div(128, image_shape[0] * image_shape[1])
    base = tensor::concat([image_video, tensor::zeros([image_shape[0], image_shape[1], 1, audio_channels, 1])], axis = 3)

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, video_sigma_shift = 1, audio_length = 2, audio_sigma_shift = 1)
    sigmas = tensor::vector(custom_sigmas, dtype = "f32")
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, :, :24]))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"photo_maker/photomaker-v1-sdxl.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/photo_maker.md — PhotoMaker Version 1

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/sdxlUnstableDiffusers_v11.safetensors"
    # @input {"type":"model","label":"PhotoMaker","category":"photomaker"}
    model_path = "models/photomaker/photomaker-v1.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/sdxl_vae.safetensors"

    # @input {"type":"text","label":"Identity images"}
    image_dir = "input/photomaker_examples/scarletthead_woman"
    # @output {"label":"Output image"}
    output_path = "output/photomaker-v1-sdxl_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a girl img, retro futurism, retro game art style but extremely beautiful, intricate details, masterpiece, best quality, space-themed, cosmic, celestial, stars, galaxies, nebulas, planets, science fiction, highly detailed"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "realistic, photo-realistic, worst quality, greyscale, bad anatomy, bad hands, error, text"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 50
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Style strength"}
    style_strength = 10.0
}

fn main() {
    base_unet = load_unet(weights)
    text = load_text_encoder(weights)
    vae = load_vae(vae_path, conv_scale = 0.03125)
    photomaker = photomaker::load(model_path, family = "sdxl")
    photomaker_lora = load_lora(model_path)
    unet = apply_lora(base_unet, photomaker_lora)
    tokens = photomaker::encode_images(photomaker, image::load_dir(image_dir))
    conditions = photomaker::encode_prompt(text, prompt, tokens, width = width, height = height)
    identity = photomaker::apply(conditions.condition, photomaker, tokens, conditions.mask)
    plain_predictor = predictor(unet, conditions.plain)
    identity_predictor = predictor(unet, identity)
    pos = switch_predictor(plain_predictor, identity_predictor, after_steps = math::floor(steps * style_strength / 100))
    neg = predictor(unet, encode_prompt(text, negative_prompt, width = width, height = height))
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng("cuda", seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"photo_maker/photomaker-v2-sdxl.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/photo_maker.md — PhotoMaker Version 2

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/sdxlUnstableDiffusers_v11.safetensors"
    # @input {"type":"model","label":"PhotoMaker","category":"photomaker"}
    model_path = "models/photomaker/photomaker-v2.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/sdxl_vae.safetensors"

    # @input {"type":"text","label":"Identity images"}
    image_dir = "input/photomaker_examples/scarletthead_woman"
    # @input {"type":"text","label":"Embedding"}
    embedding_path = "input/photomaker_examples/scarletthead_woman/id_embeds.npy"
    # @output {"label":"Output image"}
    output_path = "output/photomaker-v2-sdxl_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a girl img, retro futurism, retro game art style but extremely beautiful, intricate details, masterpiece, best quality, space-themed, cosmic, celestial, stars, galaxies, nebulas, planets, science fiction, highly detailed"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "realistic, photo-realistic, worst quality, greyscale, bad anatomy, bad hands, error, text"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 50
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
    # @input {"type":"number","label":"Style strength"}
    style_strength = 10.0
}

fn main() {
    base_unet = load_unet(weights)
    text = load_text_encoder(weights)
    vae = load_vae(vae_path, conv_scale = 0.03125)
    photomaker = photomaker::load(model_path, family = "sdxl")
    images = image::load_dir(image_dir)
    identity = tensor::load(embedding_path)
    photomaker_lora = load_lora(model_path)
    unet = apply_lora(base_unet, photomaker_lora)
    tokens = photomaker::encode_images(photomaker, images, id_embedding = identity)
    conditions = photomaker::encode_prompt(text, prompt, tokens, width = width, height = height)
    fused = photomaker::apply(conditions.condition, photomaker, tokens, conditions.mask)
    plain_predictor = predictor(unet, conditions.plain)
    identity_predictor = predictor(unet, fused)
    pos = switch_predictor(plain_predictor, identity_predictor, after_steps = math::floor(steps * style_strength / 100))
    neg = predictor(unet, encode_prompt(text, negative_prompt, width = width, height = height))
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng("cuda", seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, output)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"pid/pid-flux1-512-to-2048-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/pid.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/pid_flux1_512_to_2048_4step_bf16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/gemma_2_2b_it_elm_bf16.safetensors"
    # @input {"type":"model","label":"Tokenizer","category":"tokenizers"}
    tokenizer_path = "models/tokenizers/tokenizer_gemma2.json"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference image"}
    reference_0_path = "input/ernie_image/turbo_example.png"
    # @output {"label":"Output image","compare":"reference_0_path"}
    output_path = "output/pid-flux1-512-to-2048-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cpu"
    # @input {"type":"integer","label":"Width"}
    width = 2048
    # @input {"type":"integer","label":"Height"}
    height = 2048

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "lcm"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "lcm"
}

fn main() {
    reference_0 = image::load(reference_0_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "pid")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "pid", tokenizer = tokenizer_path)
    vae = load_vae(vae_path, family = "pid", vae_format = "flux")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros([width, height, 3, 1])
    reference_0_pixels = image::to_f32(reference_0, channels = 3)
    reference_latent_0 = vae_to_dit_latents(vae, vae_encode(vae, reference_0_pixels, rng = encode_rng))

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition, ref_latents = [reference_latent_0])
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    pixels = tensor::clamp(tensor::affine(latent, scale = 0.5, offset = 0.5), 0, 1)
    image = image::to_u8(pixels)
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"pixart/pixart-sigma-xl2-1024-ms-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/pixart.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/pixart_sigma_xl2_1024_ms.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/t5xxl.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/pixart_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/pixart-sigma-xl2-1024-ms-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "pixart")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "pixart", t5_path = text_path)
    vae = load_vae(vae_path, family = "pixart")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"pulid/pulid-flux1-schnell.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/pulid.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/flux1-schnell-Q4_K_S.gguf"
    # @input {"type":"model","label":"PuLID","category":"pulid"}
    pulid_path = "models/pulid/pulid_flux_v0.9.1.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    encoder_path = "models/clip/t5xxl_fp16.safetensors"
    # @input {"type":"model","label":"CLIP-L","category":"text_encoders"}
    clip_l_path = "models/clip/clip_l.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"text","label":"Identity"}
    identity_path = "input/source.npy"
    # @output {"label":"Output image"}
    output_path = "output/pulid-flux1-schnell_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "candid photograph of a young woman on a beach at sunset"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn main() {
    loras = load_loras(lora_paths)
    base_dit = load_dit(dit_path)
    dit = apply_loras(base_dit, loras, weights = lora_strengths)
    pulid = pulid::load(pulid_path)
    text = load_text_encoder(encoder_path, family = "flux", clip_l_path = clip_l_path)
    vae = load_vae(vae_path, family = "flux")
    identity = tensor::load(identity_path)
    condition = pulid::apply(encode_prompt(text, prompt), pulid, identity, strength = 1.0)
    predict = predictor(dit, condition)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    sigmas = make_sigmas(predict, latent = base, scheduler = scheduler, steps = steps)
    rng = make_rng("cuda", seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"qwen_image/qwen-image-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/qwen_image.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/qwen-image-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen2.5-VL-7B-Instruct-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/qwen_image_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/qwen-image-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""
    # @input {"type":"textarea","label":"Prompt"}
    prompt = "一个穿着\"QWEN\"标志的T恤的中国美女正拿着黑色的马克笔面相镜头微笑。她身后的玻璃板上手写体写着 “一、Qwen-Image的技术路线： 探索视觉生成基础模型的极限，开创理解与生成一体化的未来。二、Qwen-Image的模型特色：1、复杂文字渲染。支持中英渲染、自动布局； 2、精准图像编辑。支持文字编辑、物体增减、风格变换。三、Qwen-Image的未来愿景：赋能专业内容创作、助力生成式AI发展。”"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 2.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "qwen_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "qwen_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "qwen_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"qwen_image_2.1/qwen-image-2-1-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/qwen_image_2.1.md — Image editing

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/qwen_image_2.1_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen3VL-8B-Instruct-mmproj-BF16.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/qwen_image_2.1_vae_bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/qwen/qwen_image_2.1.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/qwen-image-2-1-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'qwen2.1.cpp' to 'sd.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 4)
}

fn prepare_reference(original, width, height) {
    return fit_reference_area(original, width * height, 32, mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "qwen_image_2_1", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "qwen_image_2_1", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "qwen_image_2_1", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    positive = encode_prompt(text, prompt, width = width, height = height, media = reference_pixels)
    negative = encode_prompt(text, negative_prompt, width = width, height = height, media = reference_pixels)
    pos = predictor(model, positive, ref_latents = reference_latents, ref_index_mode = "increase")
    neg = predictor(model, negative, ref_latents = reference_latents, ref_index_mode = "increase")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"qwen_image_2.1/qwen-image-2-1-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/qwen_image_2.1.md — Text to image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/qwen_image_2.1_int8_convrot.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3VL-8B-Instruct-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/qwen_image_2.1_vae_bf16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/qwen-image-2-1-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says 'qwen2.1.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "flux"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "qwen_image_2_1", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "qwen_image_2_1", params_backend = "cpu")
    vae = load_vae(vae_path, family = "qwen_image_2_1", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"qwen_image_edit/qwen-image-edit-2509.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/qwen_image_edit.md — Qwen Image Edit 2509

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Qwen-Image-Edit-2509-Q4_K_S.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen2.5-VL-7B-Instruct-Q8_0.gguf"
    # @input {"type":"model","label":"Vision encoder","category":"text_encoders"}
    vision_path = "models/text_encoders/Qwen2.5-VL-7B-Instruct.mmproj-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/qwen_image_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/flux/flux1-dev-q8_0.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/qwen-image-edit-2509_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'Qwen Image Edit 2509'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 2.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn prepare_reference(original, width, height) {
    return fit_reference_area(original, math::min(1048576, width * height), 32, mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "qwen_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "qwen_image", params_backend = "cpu", vision_path = vision_path)
    vae = load_vae(vae_path, family = "qwen_image", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    positive = encode_prompt(text, prompt, width = width, height = height, media = references)
    negative = encode_prompt(text, negative_prompt, width = width, height = height, media = references)
    pos = predictor(model, positive, ref_latents = reference_latents, ref_index_mode = "increase")
    neg = predictor(model, negative, ref_latents = reference_latents, ref_index_mode = "increase")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"qwen_image_edit/qwen-image-edit-2511.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/qwen_image_edit.md — Qwen Image Edit 2511

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/qwen-image-edit-2511-Q4_K_M.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_2.5_vl_7b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/qwen_image_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference images","list":true,"min":1}
    reference_paths = ["input/flux/flux1-dev-q8_0.png"]
    # @output {"label":"Output image","compare":"reference_paths"}
    output_path = "output/qwen-image-edit-2511_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'edit.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 2.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn load_reference(path) {
    return image::to_f32(image::load(path), channels = 3)
}

fn prepare_reference(original, width, height) {
    return fit_reference_area(original, math::min(1048576, width * height), 32, mode = "bilinear")
}

fn encode_reference(pixels, vae, rng) {
    return vae_to_dit_latents(vae, vae_encode(vae, pixels, rng = rng))
}

fn main() {
    references = map(reference_paths, process = load_reference)
    width = tensor::shape(references[0])[0]
    height = tensor::shape(references[0])[1]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "qwen_image", model_args = "qwen_image_zero_cond_t=true", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "qwen_image", model_args = "qwen_image_zero_cond_t=true", params_backend = "cpu")
    vae = load_vae(vae_path, family = "qwen_image", model_args = "qwen_image_zero_cond_t=true", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_pixels = map(references, process = prepare_reference, width = width, height = height)
    reference_latents = map(reference_pixels, process = encode_reference, vae = vae, rng = encode_rng)

    positive = encode_prompt(text, prompt, width = width, height = height, media = references)
    negative = encode_prompt(text, negative_prompt, width = width, height = height, media = references)
    pos = predictor(model, positive, ref_latents = reference_latents, ref_index_mode = "increase")
    neg = predictor(model, negative, ref_latents = reference_latents, ref_index_mode = "increase")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"qwen_image_edit/qwen-image-edit.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/qwen_image_edit.md — Qwen Image Edit

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Qwen_Image_Edit-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_2.5_vl_7b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/qwen_image_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Reference image"}
    reference_0_path = "input/flux/flux1-dev-q8_0.png"
    # @output {"label":"Output image","compare":"reference_0_path"}
    output_path = "output/qwen-image-edit_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "change 'flux.cpp' to 'edit.cpp'"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 1118877715456453
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 2.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn sqrt_step(estimate, index, value) {
    return (estimate + value / estimate) / 2
}

fn positive_sqrt(value) {
    return fold(tensor::to_list(tensor::arange(0, 32)), value + 1.0, process = sqrt_step, value = value)
}

fn fit_reference_area(input, area, factor, mode) {
    shape = tensor::shape(input)
    width = positive_sqrt(area * shape[0] / shape[1])
    rounded = [math::round(width / factor) * factor, math::round(width * shape[1] / shape[0] / factor) * factor]
    size = tensor::maximum(tensor::vector(rounded, dtype = "i64"), tensor::full([2], factor, dtype = "i64"))
    return tensor::interpolate(input, size = size, mode = mode)
}

fn main() {
    reference_0 = image::load(reference_0_path)
    width = tensor::shape(reference_0)[1]
    height = tensor::shape(reference_0)[2]

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "qwen_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "qwen_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "qwen_image", params_backend = "cpu")

    encode_rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    reference_0_original = image::to_f32(reference_0, channels = 3)
    reference_0_pixels = fit_reference_area(reference_0_original, math::min(1048576, width * height), 32, mode = "bilinear")
    reference_latent_0 = vae_to_dit_latents(vae, vae_encode(vae, reference_0_pixels, rng = encode_rng))

    positive = encode_prompt(text, prompt, width = width, height = height, media = [reference_0_original])
    negative = encode_prompt(text, negative_prompt, width = width, height = height, media = [reference_0_original])
    pos = predictor(model, positive, ref_latents = [reference_latent_0], ref_index_mode = "increase")
    neg = predictor(model, negative, ref_latents = [reference_latent_0], ref_index_mode = "increase")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"relay_vsr/relayvsr-x2-image-upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/relay_vsr.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/relayvsr_flash_vae_x2_fp32.safetensors"

    # @input {"type":"image","label":"Input image"}
    input_path = "input/input.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/relayvsr-x2-image-upscale_%05d.png"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Window size"}
    window_size = 16

    # @input {"type":"sampler","label":"Method"}
    sampler = "euler"
}

fn keyframe_indices(frames, stride) {
    count = tensor::shape(frames)[3]
    last = count - 1
    regular = tensor::arange(0, last, step = stride)
    return tensor::concat([regular, tensor::vector([last], dtype = "i64")], axis = 0)
}

fn upscale_window(frames, dit, flash, rng, window_size, sampler) {
    indices = keyframe_indices(frames, stride = window_size - 1)
    keyframes = tensor::index_select(frames, axis = 3, indices = indices)
    positive = { crossattn = relayvsr::positive_embedding(dit), lq_frames = keyframes }
    base = tensor::zeros(relayvsr::latent_shape(dit, keyframes))
    noise = tensor::randn_like(base, rng = rng)
    sigmas = tensor::vector([1.0, 0.0])
    positive_predictor = predictor(dit, positive)
    latent = sample(noise, sigmas, predict = positive_predictor, method = sampler, rng = rng)
    return relayvsr::decode(flash, latent, frames, keyframe_indices = indices)
}

fn main() {
    dit = load_dit(dit_path)
    flash = load_vae(vae_path)
    image = image::load(input_path, channels = 3)
    frames = tensor::unsqueeze(image, axis = 3)
    rng = make_rng("cuda", seed = seed)
    windows = video::split_windows(frames, size = window_size, overlap = 1)
    enhanced = map(windows, process = upscale_window, dit = dit, flash = flash, rng = rng, window_size = window_size, sampler = sampler)
    pixels = video::join_windows(enhanced, overlap = 1)
    saved_path = image::save(output_path, pixels[:, :, :, 0])
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"relay_vsr/relayvsr-x2-video-upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/relay_vsr.md — CLI

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/relayvsr_x2_lightx2v_int8_convrot.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/relayvsr_flash_vae_x2_fp32.safetensors"

    # @input {"type":"video","label":"Input video"}
    input_path = "input/input.avi"
    # @output {"label":"Output video","compare":"input_path"}
    output_path = "output/relayvsr-x2-video-upscale_%05d.avi"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24
    # @input {"type":"integer","label":"Window size"}
    window_size = 16

    # @input {"type":"sampler","label":"Method"}
    sampler = "euler"
}

fn keyframe_indices(frames, stride) {
    count = tensor::shape(frames)[3]
    last = count - 1
    regular = tensor::arange(0, last, step = stride)
    return tensor::concat([regular, tensor::vector([last], dtype = "i64")], axis = 0)
}

fn upscale_window(frames, dit, flash, rng, window_size, sampler) {
    indices = keyframe_indices(frames, stride = window_size - 1)
    keyframes = tensor::index_select(frames, axis = 3, indices = indices)
    positive = { crossattn = relayvsr::positive_embedding(dit), lq_frames = keyframes }
    base = tensor::zeros(relayvsr::latent_shape(dit, keyframes))
    noise = tensor::randn_like(base, rng = rng)
    sigmas = tensor::vector([1.0, 0.0])
    positive_predictor = predictor(dit, positive)
    latent = sample(noise, sigmas, predict = positive_predictor, method = sampler, rng = rng)
    return relayvsr::decode(flash, latent, frames, keyframe_indices = indices)
}

fn main() {
    dit = load_dit(dit_path)
    flash = load_vae(vae_path)
    clip = video::load(input_path, fps_num = fps)
    frames = clip.video.frames
    rng = make_rng("cuda", seed = seed)
    windows = video::split_windows(frames, size = window_size, overlap = 1)
    enhanced = map(windows, process = upscale_window, dit = dit, flash = flash, rng = rng, window_size = window_size, sampler = sampler)
    pixels = video::join_windows(enhanced, overlap = 1)
    saved_path = video::save(output_path, {frames = pixels, fps_num = clip.video.fps_num, fps_den = clip.video.fps_den}, audio = clip.audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sd/nitrosd-realism-nitrofusion.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/nitrosd-realism_f16.gguf"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/nitrosd-realism-nitrofusion_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "cute cat"

    # @input {"type":"integer","label":"Seed"}
    seed = 2024
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 1
    # @input {"type":"integer","label":"Timestep limit"}
    timestep_limit = 250
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "sgm_uniform"
}

fn nitrofusion_step(step, options) {
    time_scale = options.timestep_limit / 1000
    timestep = math::min(math::round(step.timestep * time_scale), 999)
    t = timestep / 999
    sigma = t_to_sigma(options.predict, t)
    scales = denoiser_scalings(options.predict, sigma)
    skip = scales.skip_scale * step.input_scale / scales.input_scale
    return { timestep = timestep, skip_scale = skip, output_scale = scales.output_scale }
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(model_path)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(model_path)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(model_path, conv_scale = 0.03125)
    shape = latent_shape(vae, width = width, height = height)
    base = tensor::zeros(shape)
    rng = make_rng("cuda", seed = seed)
    pos_text = encode_prompt(text, prompt, width = width, height = height)
    sampling_predict = predictor(unet, pos_text)
    sigmas = make_sigmas(sampling_predict, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(sampling_predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    options = { predict = sampling_predict, timestep_limit = timestep_limit }
    predict = predictor(unet, pos_text, transform = nitrofusion_step, transform_args = options)
    latent = sample(start, sigmas, predict = predict, method = "euler_a", rng = rng)
    pixels = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, pixels)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sd/sd1-4-img2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/sd.md — img2img example

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/sd-v1-4.ckpt"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_image_path = "input/img2img_input.png"
    # @output {"label":"Output image","compare":"input_image_path"}
    output_path = "output/sd1-4-img2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "cat with blue eyes"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"Strength","min":0,"max":1}
    strength = 0.4000000059604645
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler_a"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn slice_sigmas_by_strength(sigmas, strength) {
    steps = tensor::numel(sigmas) - 1
    retained = math::min(math::floor(steps * strength) + 1, steps)
    return sigmas[steps - retained:]
}

fn main() {
    input_image = image::load(input_image_path)
    width = tensor::shape(input_image)[1]
    height = tensor::shape(input_image)[2]

    loras = load_loras(lora_paths)
    base_model = load_unet(model_path, family = "sd1")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    base_text = load_text_encoder(model_path, family = "sd1")
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(model_path, family = "sd1")

    encode_rng = make_rng(rng_type, seed = seed)
    source = fit_canvas(input_image, width, height, mode = "nearest")
    base = vae_to_unet_latents(vae, vae_encode(vae, image::to_f32(source, channels = 3), rng = encode_rng))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    full_sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    sigmas = slice_sigmas_by_strength(full_sigmas, strength)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sd/sd1-4-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/sd.md — SD 1.4

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/sd-v1-4.ckpt"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sd1-4-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler_a"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_unet(model_path, family = "sd1")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    base_text = load_text_encoder(model_path, family = "sd1")
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(model_path, family = "sd1")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sd/sd1-5-controlnet.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/sd15.safetensors"
    # @input {"type":"model","label":"ControlNet","category":"controlnet"}
    model_path = "models/controlnet/control_openpose-fp16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_path = "input/pose.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/sd1-5-controlnet_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A dancer in a bright studio"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "karras"
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(weights)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights)
    control = controlnet::load(model_path, family = "sd1")
    pose = tensor::interpolate(image::load(input_path), size = [width, height], axes = [1, 2])
    pixels = image::to_f32(pose, channels = 3)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    rng = make_rng("cuda", seed = seed)
    positive = controlnet::apply(encode_prompt(text, prompt), control, pixels)
    negative = controlnet::apply(encode_prompt(text, negative_prompt), control, pixels)
    pos = predictor(unet, positive, prediction = "eps")
    neg = predictor(unet, negative, prediction = "eps")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sd/sd1-5-inpainting.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    weights = "models/checkpoints/sd-v1-5-inpainting.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_path = "input/input.png"
    # @input {"type":"image","label":"Mask"}
    mask_path = "input/mask.png"
    # @output {"label":"Output image"}
    output_path = "output/sd1-5-inpainting_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A red flower in the masked area"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42

    # @input {"type":"number","label":"Strength","min":0,"max":1}
    strength = 0.8
    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "karras"
}

fn latent_mask(mask, like) {
    shape = tensor::shape(like)
    w = shape[0]
    h = shape[1]
    batch = shape[3]
    resized = tensor::interpolate(image::to_f32(mask), size = [w, h], mode = "nearest")
    return tensor::broadcast_to(resized, [w, h, 1, batch])
}

fn slice_sigmas_by_strength(sigmas, strength) {
    steps = tensor::numel(sigmas) - 1
    retained = math::floor(steps * strength)
    return sigmas[steps - retained:]
}

fn main() {
    loras = load_loras(lora_paths)
    base_unet = load_unet(weights)
    unet = apply_loras(base_unet, loras, weights = lora_strengths)
    base_text = load_text_encoder(weights)
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(weights)
    source = tensor::interpolate(image::load(input_path), size = [512, 512], axes = [1, 2])
    gray = tensor::grayscale(image::load(mask_path), axis = 0)
    binary_mask = tensor::threshold(gray, threshold = 128, low = 0, high = 255)
    region = tensor::interpolate(binary_mask, size = [512, 512], axes = [1, 2], mode = "nearest_exact")
    pixels = image::to_f32(source)
    masked = tensor::lerp(pixels, 0.5, image::to_f32(region))
    encode_rng = make_rng("cuda", seed = seed)
    base = vae_to_unet_latents(vae, vae_encode(vae, pixels, rng = encode_rng))
    cond_image = vae_to_unet_latents(vae, vae_encode(vae, masked, rng = encode_rng))
    region_latent = latent_mask(region, like = base)
    condition = tensor::concat([region_latent, cond_image], axis = 2)
    denoise_mask = tensor::max_pool2d(region_latent, kernel = [3, 3], padding_before = [1, 1])
    rng = make_rng("cuda", seed = seed)
    pos = predictor(unet, encode_prompt(text, prompt), concat = condition, prediction = "eps")
    neg = predictor(unet, encode_prompt(text, negative_prompt), concat = condition, prediction = "eps")
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = slice_sigmas_by_strength(make_sigmas(guided, latent = base, scheduler = scheduler, steps = steps), strength = strength)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, base = base, denoise_mask = denoise_mask, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sd/sd1-5-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# model-source: path: "models/checkpoints/v1-5-pruned-emaonly.safetensors", url: "https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5/resolve/f03de327dd89b501a01da37fc5240cf4fdba85a1/v1-5-pruned-emaonly.safetensors", sha256: 6ce0161689b3853acaa03779ec93eafe75a02f4ced659bee03f50797806fa2fa
# docs/models/sd.md — SD 1.5

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/v1-5-pruned-emaonly.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Generated image"}
    output_path = "output/sd1-5-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width","min":64,"max":16384,"multipleOf":64}
    width = 512
    # @input {"type":"integer","label":"Height","min":64,"max":16384,"multipleOf":64}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1,"max":10000,"step":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale","min":0,"max":1000,"step":0.1}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler_a"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_unet(model_path, family = "sd1")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    base_text = load_text_encoder(model_path, family = "sd1")
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(model_path, family = "sd1")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sd/sdxl-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/sd.md — SDXL

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/sd_xl_base_1.0.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/sdxl_vae-fp16-fix.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sdxl-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""
    # @input {"type":"checkbox","label":"Zero negative"}
    zero_negative = true

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 7.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler_a"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn sdxl_zero_text(cond) {
    zeroed = zero_out(cond, fields = ["crossattn"])
    pooled_zeros = tensor::zeros_like(cond.vector[:1280])
    adm = tensor::replace_slice(cond.vector, pooled_zeros, axis = 0, start = 0)
    return {crossattn = zeroed.crossattn, vector = adm}
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_unet(model_path, family = "sdxl")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    base_text = load_text_encoder(model_path, family = "sdxl")
    text = apply_loras(base_text, loras, weights = lora_strengths, require_match = false)
    vae = load_vae(vae_path, family = "sdxl", conv_scale = 0.03125)

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative_text = encode_prompt(text, negative_prompt, width = width, height = height)
    negative = if zero_negative {
        sdxl_zero_text(negative_text)
    } else {
        {crossattn = negative_text.crossattn, vector = negative_text.vector}
    }
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, unet_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sd3/sd3-5-large-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/sd3.md — SD3.5 Large

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/sd3.5_large.safetensors"
    # @input {"type":"model","label":"CLIP-L","category":"text_encoders"}
    clip_l_path = "models/clip/clip_l.safetensors"
    # @input {"type":"model","label":"CLIP-G","category":"text_encoders"}
    clip_g_path = "models/clip/clip_g.safetensors"
    # @input {"type":"model","label":"T5","category":"text_encoders"}
    t5_path = "models/clip/t5xxl_fp16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sd3-5-large-txt2img_%05d.png"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""
    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat holding a sign says \\\"Stable diffusion 3.5 Large\\\""
    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "sd3")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(model_path, clip_g_path = clip_g_path, clip_l_path = clip_l_path, family = "sd3", t5_path = t5_path)
    vae = load_vae(model_path, family = "sd3")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"seedvr2/seedvr2-3b-image-upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/seedvr2.md — Upscale an image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/seedvr2_3b_int8_convrot.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/seedvr2_ema_vae_fp16.safetensors"

    # @input {"type":"image","label":"Input image"}
    input_path = "input/input.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/seedvr2-3b-image-upscale_%05d.png"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Window size"}
    window_size = 5
    # @input {"type":"integer","label":"Factor"}
    factor = 2
}

fn prepare_seedvr2_frames(frames, width, height, count) {
    aligned_width = math::ceil_div(width, 16) * 16
    aligned_height = math::ceil_div(height, 16) * 16
    padded_count = math::ceil_div(count - 1, 4) * 4 + 1
    planar = tensor::permute(tensor::cast(frames, "f32"), axes = [1, 2, 3, 0])
    pixels = tensor::div(planar, 255.0)
    scaled = tensor::clamp(tensor::interpolate(pixels, [width, height], mode = "bicubic"), min = 0, max = 1)
    padded = tensor::pad(scaled, [0, aligned_width - width, 0, aligned_height - height])
    tail = tensor::full([padded_count - count], count - 1, dtype = "i64")
    indices = tensor::concat([tensor::arange(0, count), tail], axis = 0)
    extended = tensor::index_select(padded, axis = 2, indices = indices)
    return tensor::reshape(extended, [aligned_width, aligned_height, padded_count, 3, 1])
}

fn upscale_window(frames, dit, vae, embedding, factor, rng) {
    shape = tensor::shape(frames)
    width = shape[1] * factor
    height = shape[2] * factor
    count = shape[3]
    pixels = prepare_seedvr2_frames(frames, width, height, count)
    encoded = vae_encode(vae, pixels, rng = rng, posterior = "mode")
    condition_latent = vae_to_dit_latents(vae, encoded)
    encoded_shape = tensor::shape(encoded)
    mask_shape = [encoded_shape[0], encoded_shape[1], encoded_shape[2], 1, encoded_shape[4]]
    mask = tensor::full(mask_shape, 1)
    condition = { crossattn = embedding, concat = tensor::concat([condition_latent, mask], axis = 3) }
    noise = tensor::randn_like(condition_latent, rng = rng)
    sigmas = tensor::vector([1.0, 0.0])
    sampling_predictor = predictor(dit, condition)
    latent = sample(noise, sigmas, predict = sampling_predictor, method = "euler", rng = rng)
    decoded = vae_decode(vae, dit_to_vae_latents(vae, latent), dtype = "f32")
    cropped = tensor::crop(decoded, axes = [0, 1, 2], start = [0, 0, 0], size = [width, height, count])
    planar = tensor::reshape(cropped, [width, height, count, 3])
    output = tensor::cast(tensor::mul(tensor::permute(planar, axes = [3, 0, 1, 2]), 255.0), "u8")
    return output
}

fn main() {
    dit = load_dit(dit_path)
    vae = load_vae(vae_path)
    image = image::load(input_path, channels = 3)
    source_frames = tensor::unsqueeze(image, axis = 3)
    rng = make_rng("cuda", seed = seed)
    embedding = seedvr2::positive_embedding(dit)
    windows = video::split_windows(source_frames, size = window_size)
    upscaled = map(windows, process = upscale_window, dit = dit, vae = vae, embedding = embedding, factor = factor, rng = rng)
    output = video::join_windows(upscaled)
    saved_path = image::save(output_path, output[:, :, :, 0])
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"seedvr2/seedvr2-3b-video-upscale.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/seedvr2.md — Upscale a video

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/seedvr2_3b_int8_convrot.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/seedvr2_ema_vae_fp16.safetensors"

    # @input {"type":"video","label":"Input video"}
    input_path = "input/input.avi"
    # @output {"label":"Output video","compare":"input_path"}
    output_path = "output/seedvr2-3b-video-upscale_%05d.avi"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 24
    # @input {"type":"integer","label":"Window size"}
    window_size = 1
    # @input {"type":"integer","label":"Factor"}
    factor = 2
}

fn prepare_seedvr2_frames(frames, width, height, count) {
    aligned_width = math::ceil_div(width, 16) * 16
    aligned_height = math::ceil_div(height, 16) * 16
    padded_count = math::ceil_div(count - 1, 4) * 4 + 1
    planar = tensor::permute(tensor::cast(frames, "f32"), axes = [1, 2, 3, 0])
    pixels = tensor::div(planar, 255.0)
    scaled = tensor::clamp(tensor::interpolate(pixels, [width, height], mode = "bicubic"), min = 0, max = 1)
    padded = tensor::pad(scaled, [0, aligned_width - width, 0, aligned_height - height])
    tail = tensor::full([padded_count - count], count - 1, dtype = "i64")
    indices = tensor::concat([tensor::arange(0, count), tail], axis = 0)
    extended = tensor::index_select(padded, axis = 2, indices = indices)
    return tensor::reshape(extended, [aligned_width, aligned_height, padded_count, 3, 1])
}

fn upscale_window(frames, dit, vae, embedding, factor, rng) {
    shape = tensor::shape(frames)
    width = shape[1] * factor
    height = shape[2] * factor
    count = shape[3]
    pixels = prepare_seedvr2_frames(frames, width, height, count)
    encoded = vae_encode(vae, pixels, rng = rng, posterior = "mode")
    condition_latent = vae_to_dit_latents(vae, encoded)
    encoded_shape = tensor::shape(encoded)
    mask_shape = [encoded_shape[0], encoded_shape[1], encoded_shape[2], 1, encoded_shape[4]]
    mask = tensor::full(mask_shape, 1)
    condition = { crossattn = embedding, concat = tensor::concat([condition_latent, mask], axis = 3) }
    noise = tensor::randn_like(condition_latent, rng = rng)
    sigmas = tensor::vector([1.0, 0.0])
    sampling_predictor = predictor(dit, condition)
    latent = sample(noise, sigmas, predict = sampling_predictor, method = "euler", rng = rng)
    decoded = vae_decode(vae, dit_to_vae_latents(vae, latent), dtype = "f32")
    cropped = tensor::crop(decoded, axes = [0, 1, 2], start = [0, 0, 0], size = [width, height, count])
    planar = tensor::reshape(cropped, [width, height, count, 3])
    output = tensor::cast(tensor::mul(tensor::permute(planar, axes = [3, 0, 1, 2]), 255.0), "u8")
    return output
}

fn main() {
    dit = load_dit(dit_path)
    vae = load_vae(vae_path)
    clip = video::load(input_path, fps_num = fps)
    rng = make_rng("cuda", seed = seed)
    embedding = seedvr2::positive_embedding(dit)
    windows = video::split_windows(clip.video.frames, size = window_size)
    upscaled = map(windows, process = upscale_window, dit = dit, vae = vae, embedding = embedding, factor = factor, rng = rng)
    output = video::join_windows(upscaled)
    saved_path = video::save(output_path, {frames = output, fps_num = clip.video.fps_num, fps_den = clip.video.fps_den}, audio = clip.audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sefi_image/sefi-1b-base-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/sefi_image.md — 1B / 2B base

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/sefi_1b_base.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3_vl_2b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sefi-1b-base-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a photograph of an orange tabby cat sitting on a couch"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 50
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "sefi_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "sefi_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "sefi_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))

    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    dual_schedule = sefi::make_sigmas(steps = steps)
    sigmas = dual_schedule.sigmas
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sefi::sample(start, sigmas, predict = guided, semantic_sigmas = dual_schedule.semantic_sigmas, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, 16:144]))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sefi_image/sefi-1b-turbo-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/sefi_image.md — 1B / 2B turbo

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/sefi_1b_turbo.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3_vl_2b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sefi-1b-turbo-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a photograph of an orange tabby cat sitting on a couch"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "sefi_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "sefi_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "sefi_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    dual_schedule = sefi::make_sigmas(steps = steps)
    sigmas = dual_schedule.sigmas
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sefi::sample(start, sigmas, predict = predict, semantic_sigmas = dual_schedule.semantic_sigmas, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, 16:144]))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sefi_image/sefi-5b-turbo-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# CLI/context: --max-vram 8
# docs/models/sefi_image.md — 5B (needs streaming on 12 GiB VRAM)

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/sefi_5b_turbo.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen3_vl_4b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sefi-5b-turbo-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a photograph of an orange tabby cat sitting on a couch"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 4
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "sefi_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "sefi_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "sefi_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))

    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    dual_schedule = sefi::make_sigmas(steps = steps)
    sigmas = dual_schedule.sigmas
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sefi::sample(start, sigmas, predict = predict, semantic_sigmas = dual_schedule.semantic_sigmas, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, 16:144]))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sefi_image/sefi-image-5b-rl.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/SeFi-Image-5B-RL.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    encoder_path = "models/text_encoders/Qwen3-VL-4B-Instruct.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/flux2_ae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sefi-image-5b-rl_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A small house in a forest clearing, warm afternoon light"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4
}

fn main() {
    loras = load_loras(lora_paths)
    base_dit = load_dit(dit_path)
    dit = apply_loras(base_dit, loras, weights = lora_strengths)
    text = load_text_encoder(encoder_path, family = "sefi_image")
    vae = load_vae(vae_path, family = "sefi_image")
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    schedule = sefi::make_sigmas(steps = 20)
    rng = make_rng("cuda", seed = seed)
    pos = predictor(dit, encode_prompt(text, prompt))
    neg = predictor(dit, encode_prompt(text, negative_prompt))
    guided = cfg(pos, neg, scale = cfg_scale)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = schedule.sigmas[0])
    latent = sefi::sample(start, schedule.sigmas, predict = guided, semantic_sigmas = schedule.semantic_sigmas, finish = true, rng = rng)
    texture = latent[:, :, 16:144]
    image = vae_decode(vae, dit_to_vae_latents(vae, texture))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"sensenova_u1/sensenova-u1-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/sensenova_u1.md — Text to image

var {
    # @input {"type":"model","label":"Checkpoint","category":"checkpoints"}
    model_path = "models/checkpoints/SenseNova-U1.5-8B-MoT"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/sensenova-u1-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "<|im_start|>user\n<|im_end|>\n<|im_start|>assistant\n<img>"
    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a red cube on a white background"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 2048
    # @input {"type":"integer","label":"Height"}
    height = 2048

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 50
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 4.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "sensenova_u1_5")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(model_path, family = "sensenova_u1_5")
    vae = load_vae(model_path, family = "sensenova_u1_5")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height, raw = true)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-first-last-frame-14b.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.1 FLF2V 14B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.1-flf2v-14b-720p-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"Vision encoder","category":"clip_vision"}
    vision_path = "models/clip_vision/clip_vision_h.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/start_image.png"
    # @input {"type":"image","label":"Last frame"}
    last_frame_path = "input/end_image.png"
    # @output {"label":"Output video"}
    output_path = "output/wan2-1-first-last-frame-14b_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "glass flower blossom"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 480
    # @input {"type":"integer","label":"Height"}
    height = 832
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)
    last_frame = image::load(last_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    last_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(last_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    condition_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    condition_first = tensor::replace_slice(condition_blank, first_frame_pixels, axis = 2, start = 0)
    condition_pixels = tensor::replace_slice(condition_first, last_frame_pixels, axis = 2, start = frames - 1)
    condition_latent = vae_to_dit_latents(vae, vae_encode(vae, condition_pixels, rng = rng))
    condition_shape = tensor::shape(condition_latent)
    mask_blank = tensor::zeros([condition_shape[0], condition_shape[1], condition_shape[2], 4, 1])
    first_mask = tensor::index_fill(mask_blank, axis = 2, indices = [0], value = 1)
    last_mask = tensor::index_fill(first_mask[:, :, :, 3:4], axis = 2, indices = [condition_shape[2] - 1], value = 1)
    image_mask = tensor::replace_slice(first_mask, last_mask, axis = 3, start = 3)
    video_concat = tensor::concat([image_mask, condition_latent], axis = 3)
    vision = load_vision_encoder(vision_path, family = "wan2", params_backend = "cpu")
    vision_first = encode_vision(vision, image::to_u8(first_frame_pixels[:, :, 0]))
    vision_end = encode_vision(vision, image::to_u8(last_frame_pixels[:, :, 0]))
    vision_condition = tensor::concat([vision_first, vision_end], axis = 1)
    positive_text = encode_prompt(text, prompt, width = width, height = height)
    negative_text = encode_prompt(text, negative_prompt, width = width, height = height)
    positive = {crossattn = positive_text.crossattn, vector = vision_condition}
    negative = {crossattn = negative_text.crossattn, vector = vision_condition}
    pos = predictor(model, positive, concat = video_concat)
    neg = predictor(model, negative, concat = video_concat)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-i2v-14b.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.1 I2V 14B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.1-i2v-14b-480p-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"Vision encoder","category":"clip_vision"}
    vision_path = "models/clip_vision/clip_vision_h.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/cat_with_sd_cpp_42.png"
    # @output {"label":"Output video"}
    output_path = "output/wan2-1-i2v-14b_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 480
    # @input {"type":"integer","label":"Height"}
    height = 832
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    condition_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    condition_pixels = tensor::replace_slice(condition_blank, first_frame_pixels, axis = 2, start = 0)
    condition_latent = vae_to_dit_latents(vae, vae_encode(vae, condition_pixels, rng = rng))
    condition_shape = tensor::shape(condition_latent)
    mask_blank = tensor::zeros([condition_shape[0], condition_shape[1], condition_shape[2], 4, 1])
    image_mask = tensor::index_fill(mask_blank, axis = 2, indices = [0], value = 1)
    video_concat = tensor::concat([image_mask, condition_latent], axis = 3)
    vision = load_vision_encoder(vision_path, family = "wan2", params_backend = "cpu")
    vision_condition = encode_vision(vision, image::to_u8(first_frame_pixels[:, :, 0]))
    positive_text = encode_prompt(text, prompt, width = width, height = height)
    negative_text = encode_prompt(text, negative_prompt, width = width, height = height)
    positive = {crossattn = positive_text.crossattn, vector = vision_condition}
    negative = {crossattn = negative_text.crossattn, vector = vision_condition}
    pos = predictor(model, positive, concat = video_concat)
    neg = predictor(model, negative, concat = video_concat)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-t2v-1-3b.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.1 T2V 1.3B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.1_t2v_1.3B_fp16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/wan2-1-t2v-1-3b_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部， 畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2")

    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-t2v-14b.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.1 T2V 14B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.1-t2v-14b-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/wan2-1-t2v-14b_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-vace-1-3b-ref2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — R2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.1-vace-1.3b-q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/cat_with_sd_cpp_42.png"
    # @output {"label":"Output video"}
    output_path = "output/wan2-1-vace-1-3b-ref2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部， 畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    control_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    inactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    reactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    vace_shape = tensor::shape(inactive)
    vace_channels = math::floor(width / vace_shape[0]) * math::floor(height / vace_shape[1])
    vace_mask = tensor::full([vace_shape[0], vace_shape[1], vace_shape[2], vace_channels, 1], 1)
    vace_video = tensor::concat([inactive, reactive], axis = 3)
    vace_reference = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    reference_context = tensor::concat([vace_reference, tensor::zeros_like(vace_reference)], axis = 3)
    vace_pixels = tensor::concat([reference_context, vace_video], axis = 2)
    vace_masks = tensor::pad(vace_mask, [0, 0, 0, 0, 1, 0])
    base = tensor::pad(video_base, [0, 0, 0, 0, 1, 0])
    vace_context = tensor::concat([vace_pixels, vace_masks], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, vace_context = vace_context)
    neg = predictor(model, negative, vace_context = vace_context)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, 1:]))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-vace-1-3b-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — T2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.1-vace-1.3b-q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/wan2-1-vace-1-3b-txt2video_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部， 畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 1
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    control_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    inactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    reactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    vace_shape = tensor::shape(inactive)
    vace_channels = math::floor(width / vace_shape[0]) * math::floor(height / vace_shape[1])
    vace_mask = tensor::full([vace_shape[0], vace_shape[1], vace_shape[2], vace_channels, 1], 1)
    vace_video = tensor::concat([inactive, reactive], axis = 3)
    vace_context = tensor::concat([vace_video, vace_mask], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, vace_context = vace_context)
    neg = predictor(model, negative, vace_context = vace_context)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, output_frames[:, :, :, 0])
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-vace-1-3b-video2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — V2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.1-vace-1.3b-q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/dance_girl.jpg"
    # @input {"type":"video","label":"Control video"}
    control_video_path = "input/control.avi"
    # @output {"label":"Output video"}
    output_path = "output/wan2-1-vace-1-3b-video2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "The girl is dancing in a sea of flowers, slowly moving her hands. There is a close - up shot of her upper body. The character is surrounded by other transparent glass flowers in the style of Nicoletta Ceccoli, creating a beautiful, surreal, and emotionally expressive movie scene with a white. transparent feel and a dreamyl atmosphere."
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部， 畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 480
    # @input {"type":"integer","label":"Height"}
    height = 832
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn control_frame_pixels(index, args) {
    pixels = image::to_f32(fit_canvas(args.frames[:, :, :, index], args.width, args.height, mode = "nearest"), channels = 3)
    return tensor::unsqueeze(pixels, axis = 2)
}

fn main() {
    control_video_media = video::load(control_video_path, max_frames = frames, fps_num = fps, audio = false)
    control_video = control_video_media.video.frames
    control_count = tensor::shape(control_video)[3]
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    control_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    control_indices = tensor::to_list(tensor::arange(0, control_count))
    control_parts = map(control_indices, process = control_frame_pixels, args = {frames = control_video, width = width, height = height})
    control_short = tensor::concat(control_parts, axis = 2)
    control_pixels = tensor::pad(control_short, [0, 0, 0, 0, 0, frames - tensor::shape(control_short)[2]], value = 0.5)
    inactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    reactive = vae_to_dit_latents(vae, vae_encode(vae, control_pixels, rng = rng))
    vace_shape = tensor::shape(inactive)
    vace_channels = math::floor(width / vace_shape[0]) * math::floor(height / vace_shape[1])
    vace_mask = tensor::full([vace_shape[0], vace_shape[1], vace_shape[2], vace_channels, 1], 1)
    vace_video = tensor::concat([inactive, reactive], axis = 3)
    vace_reference = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    reference_context = tensor::concat([vace_reference, tensor::zeros_like(vace_reference)], axis = 3)
    vace_pixels = tensor::concat([reference_context, vace_video], axis = 2)
    vace_masks = tensor::pad(vace_mask, [0, 0, 0, 0, 1, 0])
    base = tensor::pad(video_base, [0, 0, 0, 0, 1, 0])
    vace_context = tensor::concat([vace_pixels, vace_masks], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, vace_context = vace_context)
    neg = predictor(model, negative, vace_context = vace_context)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, 1:]))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-vace-14b-ref2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — R2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Wan2.1_14B_VACE-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/cat_with_sd_cpp_42.png"
    # @output {"label":"Output video"}
    output_path = "output/wan2-1-vace-14b-ref2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部， 畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    control_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    inactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    reactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    vace_shape = tensor::shape(inactive)
    vace_channels = math::floor(width / vace_shape[0]) * math::floor(height / vace_shape[1])
    vace_mask = tensor::full([vace_shape[0], vace_shape[1], vace_shape[2], vace_channels, 1], 1)
    vace_video = tensor::concat([inactive, reactive], axis = 3)
    vace_reference = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    reference_context = tensor::concat([vace_reference, tensor::zeros_like(vace_reference)], axis = 3)
    vace_pixels = tensor::concat([reference_context, vace_video], axis = 2)
    vace_masks = tensor::pad(vace_mask, [0, 0, 0, 0, 1, 0])
    base = tensor::pad(video_base, [0, 0, 0, 0, 1, 0])
    vace_context = tensor::concat([vace_pixels, vace_masks], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, vace_context = vace_context)
    neg = predictor(model, negative, vace_context = vace_context)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, 1:]))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-vace-14b-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — T2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Wan2.1_14B_VACE-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/wan2-1-vace-14b-txt2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部， 畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    control_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    inactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    reactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    vace_shape = tensor::shape(inactive)
    vace_channels = math::floor(width / vace_shape[0]) * math::floor(height / vace_shape[1])
    vace_mask = tensor::full([vace_shape[0], vace_shape[1], vace_shape[2], vace_channels, 1], 1)
    vace_video = tensor::concat([inactive, reactive], axis = 3)
    vace_context = tensor::concat([vace_video, vace_mask], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, vace_context = vace_context)
    neg = predictor(model, negative, vace_context = vace_context)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-1-vace-14b-video2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — V2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Wan2.1_14B_VACE-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/dance_girl.jpg"
    # @input {"type":"video","label":"Control video"}
    control_video_path = "input/control.avi"
    # @output {"label":"Output video"}
    output_path = "output/wan2-1-vace-14b-video2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "The girl is dancing in a sea of flowers, slowly moving her hands. There is a close - up shot of her upper body. The character is surrounded by other transparent glass flowers in the style of Nicoletta Ceccoli, creating a beautiful, surreal, and emotionally expressive movie scene with a white. transparent feel and a dreamyl atmosphere."
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部， 畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 480
    # @input {"type":"integer","label":"Height"}
    height = 832
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn control_frame_pixels(index, args) {
    pixels = image::to_f32(fit_canvas(args.frames[:, :, :, index], args.width, args.height, mode = "nearest"), channels = 3)
    return tensor::unsqueeze(pixels, axis = 2)
}

fn main() {
    control_video_media = video::load(control_video_path, max_frames = frames, fps_num = fps, audio = false)
    control_video = control_video_media.video.frames
    control_count = tensor::shape(control_video)[3]
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    control_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    control_indices = tensor::to_list(tensor::arange(0, control_count))
    control_parts = map(control_indices, process = control_frame_pixels, args = {frames = control_video, width = width, height = height})
    control_short = tensor::concat(control_parts, axis = 2)
    control_pixels = tensor::pad(control_short, [0, 0, 0, 0, 0, frames - tensor::shape(control_short)[2]], value = 0.5)
    inactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    reactive = vae_to_dit_latents(vae, vae_encode(vae, control_pixels, rng = rng))
    vace_shape = tensor::shape(inactive)
    vace_channels = math::floor(width / vace_shape[0]) * math::floor(height / vace_shape[1])
    vace_mask = tensor::full([vace_shape[0], vace_shape[1], vace_shape[2], vace_channels, 1], 1)
    vace_video = tensor::concat([inactive, reactive], axis = 3)
    vace_reference = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    reference_context = tensor::concat([vace_reference, tensor::zeros_like(vace_reference)], axis = 3)
    vace_pixels = tensor::concat([reference_context, vace_video], axis = 2)
    vace_masks = tensor::pad(vace_mask, [0, 0, 0, 0, 1, 0])
    base = tensor::pad(video_base, [0, 0, 0, 0, 1, 0])
    vace_context = tensor::concat([vace_pixels, vace_masks], axis = 3)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, vace_context = vace_context)
    neg = predictor(model, negative, vace_context = vace_context)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, 1:]))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-first-last-frame-a14b.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.2 FLF2V 14B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Wan2.2-I2V-A14B-LowNoise-Q8_0.gguf"
    # @input {"type":"model","label":"High-noise diffusion model","category":"diffusion_models"}
    high_model_path = "models/diffusion_models/Wan2.2-I2V-A14B-HighNoise-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"Low-noise LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"Low-noise LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"model","label":"High-noise LoRAs","category":"loras","list":true,"pair":"high_lora_strengths"}
    high_lora_paths = []
    # @input {"type":"number","label":"High-noise LoRA strength","list":true,"default":1}
    high_lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/start_image.png"
    # @input {"type":"image","label":"Last frame"}
    last_frame_path = "input/end_image.png"
    # @output {"label":"Output video"}
    output_path = "output/wan2-2-first-last-frame-a14b_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "glass flower blossom"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 480
    # @input {"type":"integer","label":"Height"}
    height = 832
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 18
    # @input {"type":"integer","label":"High-noise steps","min":1}
    high_noise_steps = 8
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)
    last_frame = image::load(last_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2_2_i2v", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2_2_i2v", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2_2_i2v", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    last_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(last_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    condition_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    condition_first = tensor::replace_slice(condition_blank, first_frame_pixels, axis = 2, start = 0)
    condition_pixels = tensor::replace_slice(condition_first, last_frame_pixels, axis = 2, start = frames - 1)
    condition_latent = vae_to_dit_latents(vae, vae_encode(vae, condition_pixels, rng = rng))
    condition_shape = tensor::shape(condition_latent)
    mask_blank = tensor::zeros([condition_shape[0], condition_shape[1], condition_shape[2], 4, 1])
    first_mask = tensor::index_fill(mask_blank, axis = 2, indices = [0], value = 1)
    last_mask = tensor::index_fill(first_mask[:, :, :, 3:4], axis = 2, indices = [condition_shape[2] - 1], value = 1)
    image_mask = tensor::replace_slice(first_mask, last_mask, axis = 3, start = 3)
    video_concat = tensor::concat([image_mask, condition_latent], axis = 3)
    high_unpatched = load_dit(high_model_path, family = "wan2_2_i2v", params_backend = "cpu")
    high_base = apply_loras(high_unpatched, load_loras(high_lora_paths), weights = high_lora_strengths)

    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, concat = video_concat)
    neg = predictor(model, negative, concat = video_concat)
    guided = cfg(pos, neg, scale = cfg_scale)
    high_pos = predictor(high_base, positive, concat = video_concat)
    high_neg = predictor(high_base, negative, concat = video_concat)
    high_guided = cfg(high_pos, high_neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    split = math::min(high_noise_steps, tensor::numel(sigmas) - 1)
    handoff = sample(start, sigmas[:split + 1], predict = high_guided, method = method, rng = rng)
    latent = sample(handoff, sigmas[split:], predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-i2v-a14b.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.2 I2V A14B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Wan2.2-I2V-A14B-LowNoise-Q8_0.gguf"
    # @input {"type":"model","label":"High-noise diffusion model","category":"diffusion_models"}
    high_model_path = "models/diffusion_models/Wan2.2-I2V-A14B-HighNoise-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"Low-noise LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"Low-noise LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"model","label":"High-noise LoRAs","category":"loras","list":true,"pair":"high_lora_strengths"}
    high_lora_paths = []
    # @input {"type":"number","label":"High-noise LoRA strength","list":true,"default":1}
    high_lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/cat_with_sd_cpp_42.png"
    # @output {"label":"Output video"}
    output_path = "output/wan2-2-i2v-a14b_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 18
    # @input {"type":"integer","label":"High-noise steps","min":1}
    high_noise_steps = 8
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2_2_i2v", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2_2_i2v", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2_2_i2v", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    condition_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    condition_pixels = tensor::replace_slice(condition_blank, first_frame_pixels, axis = 2, start = 0)
    condition_latent = vae_to_dit_latents(vae, vae_encode(vae, condition_pixels, rng = rng))
    condition_shape = tensor::shape(condition_latent)
    mask_blank = tensor::zeros([condition_shape[0], condition_shape[1], condition_shape[2], 4, 1])
    image_mask = tensor::index_fill(mask_blank, axis = 2, indices = [0], value = 1)
    video_concat = tensor::concat([image_mask, condition_latent], axis = 3)
    high_unpatched = load_dit(high_model_path, family = "wan2_2_i2v", params_backend = "cpu")
    high_base = apply_loras(high_unpatched, load_loras(high_lora_paths), weights = high_lora_strengths)

    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, concat = video_concat)
    neg = predictor(model, negative, concat = video_concat)
    guided = cfg(pos, neg, scale = cfg_scale)
    high_pos = predictor(high_base, positive, concat = video_concat)
    high_neg = predictor(high_base, negative, concat = video_concat)
    high_guided = cfg(high_pos, high_neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    split = math::min(high_noise_steps, tensor::numel(sigmas) - 1)
    handoff = sample(start, sigmas[:split + 1], predict = high_guided, method = method, rng = rng)
    latent = sample(handoff, sigmas[split:], predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-s2v-14b.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.2 S2V 14B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.2_s2v-14B-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"Audio encoder","category":"text_encoders"}
    audio_encoder_path = "models/text_encoders/audio_encoders/wav2vec2_large_english_fp16.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/cat_with_sd_cpp_42.png"
    # @input {"type":"audio","label":"Driving audio"}
    driving_audio_path = "input/speech.wav"
    # @output {"label":"Output video"}
    output_path = "output/wan2-2-s2v-14b_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a person is talking"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 81
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    driving_audio_media = audio::load(driving_audio_path)
    sample_rate = driving_audio_media.sample_rate
    driving_audio = driving_audio_media.samples
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2_2_s2v", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2_2_s2v", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2_2_s2v", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    reference_video = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng, tiling = tiling()))
    reference_shape = tensor::shape(reference_video)
    reference_latent = tensor::reshape(reference_video, reference_shape[:4])
    audio_encoder = load_audio_encoder(audio_encoder_path, family = "wan2_2_s2v", params_backend = "cpu")
    speech = encode_audio(audio_encoder, driving_audio, sample_rate = sample_rate)
    audio_embedding = wan::s2v_audio_window(speech, latent_frames = tensor::shape(base)[2])
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, ref_latents = [reference_latent], audio_embedding = audio_embedding)
    neg = predictor(model, negative, ref_latents = [reference_latent], audio_embedding = audio_embedding)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent), tiling = tiling())
    audio = {samples = driving_audio[:, :math::floor(sample_rate * frames / fps)], sample_rate = sample_rate}
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = audio)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-t2v-a14b-image.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.2 T2V A14B T2I

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Wan2.2-T2V-A14B-LowNoise-Q8_0.gguf"
    # @input {"type":"model","label":"High-noise diffusion model","category":"diffusion_models"}
    high_model_path = "models/diffusion_models/Wan2.2-T2V-A14B-HighNoise-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"Low-noise LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"Low-noise LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"model","label":"High-noise LoRAs","category":"loras","list":true,"pair":"high_lora_strengths"}
    high_lora_paths = []
    # @input {"type":"number","label":"High-noise LoRA strength","list":true,"default":1}
    high_lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/wan2-2-t2v-a14b-image_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 9
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 18
    # @input {"type":"integer","label":"High-noise steps","min":1}
    high_noise_steps = 8
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    high_unpatched = load_dit(high_model_path, family = "wan2", params_backend = "cpu")
    high_base = apply_loras(high_unpatched, load_loras(high_lora_paths), weights = high_lora_strengths)

    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    high_pos = predictor(high_base, positive)
    high_neg = predictor(high_base, negative)
    high_guided = cfg(high_pos, high_neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    split = math::min(high_noise_steps, tensor::numel(sigmas) - 1)
    handoff = sample(start, sigmas[:split + 1], predict = high_guided, method = method, rng = rng)
    latent = sample(handoff, sigmas[split:], predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-t2v-a14b.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — Wan2.2 T2V A14B

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Wan2.2-T2V-A14B-LowNoise-Q8_0.gguf"
    # @input {"type":"model","label":"High-noise diffusion model","category":"diffusion_models"}
    high_model_path = "models/diffusion_models/Wan2.2-T2V-A14B-HighNoise-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"Low-noise LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"Low-noise LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"model","label":"High-noise LoRAs","category":"loras","list":true,"pair":"high_lora_strengths"}
    high_lora_paths = []
    # @input {"type":"number","label":"High-noise LoRA strength","list":true,"default":1}
    high_lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/wan2-2-t2v-a14b_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 18
    # @input {"type":"integer","label":"High-noise steps","min":1}
    high_noise_steps = 8
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    high_unpatched = load_dit(high_model_path, family = "wan2", params_backend = "cpu")
    high_base = apply_loras(high_unpatched, load_loras(high_lora_paths), weights = high_lora_strengths)

    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    high_pos = predictor(high_base, positive)
    high_neg = predictor(high_base, negative)
    high_guided = cfg(high_pos, high_neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    split = math::min(high_noise_steps, tensor::numel(sigmas) - 1)
    handoff = sample(start, sigmas[:split + 1], predict = high_guided, method = method, rng = rng)
    latent = sample(handoff, sigmas[split:], predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-ti2v-5b-fastwan-img2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — FastWan three-step I2V preset

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/fastwan_ti2v_5b_q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan2.2_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "assets/fastwan/wan_i2v_input.JPG"
    # @output {"label":"Output video"}
    output_path = "output/wan2-2-ti2v-5b-fastwan-img2video_%05d.avi"
    # @input {"type":"textarea","label":"Prompt"}
    prompt = "Summer beach vacation style, a white cat wearing sunglasses sits on a surfboard. The fluffy-furred feline gazes directly at the camera with a relaxed expression. Blurred beach scenery forms the background featuring crystal-clear waters, distant green hills, and a blue sky dotted with white clouds. The cat assumes a naturally relaxed posture, as if savoring the sea breeze and warm sunlight. A close-up shot highlights the feline's intricate details and the refreshing atmosphere of the seaside."

    # @input {"type":"integer","label":"Seed"}
    seed = 1024
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 480
    # @input {"type":"integer","label":"Height"}
    height = 832
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 81
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2_2_ti2v", params_backend = "cpu", flash_attn_mode = "on")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2_2_ti2v", params_backend = "cpu", t5_path = text_path, flash_attn_mode = "off")
    vae = load_vae(vae_path, family = "wan2_2_ti2v", params_backend = "cpu", flash_attn_mode = "off")

    rng = make_rng(rng_type, seed = seed)
    vae_tiling = tiling(tile_size_w = 256, tile_size_h = 256)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    first_latent = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng, tiling = vae_tiling))
    base = tensor::replace_slice(video_base, first_latent, axis = 2, start = 0)
    video_shape = tensor::shape(video_base)
    mask_blank = tensor::full([video_shape[0], video_shape[1], video_shape[2], 1, 1], 1)
    video_mask = tensor::index_fill(mask_blank, axis = 2, indices = [0], value = 0)
    positive = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, positive)
    sigmas = tensor::vector([1.0, 0.757, 0.522, 0.0])
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = "lcm", rng = rng, base = base, denoise_mask = video_mask, mask_input = true)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent), tiling = vae_tiling)
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-ti2v-5b-fastwan-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — FastWan three-step T2V preset

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/fastwan_ti2v_5b_q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan2.2_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/wan2-2-ti2v-5b-fastwan-txt2video_%05d.avi"
    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A curious raccoon peers through a vibrant field of yellow sunflowers, its eyes wide with interest."

    # @input {"type":"integer","label":"Seed"}
    seed = 1024
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 81
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2_2_ti2v", params_backend = "cpu", flash_attn_mode = "on")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2_2_ti2v", params_backend = "cpu", t5_path = text_path, flash_attn_mode = "off")
    vae = load_vae(vae_path, family = "wan2_2_ti2v", params_backend = "cpu", flash_attn_mode = "off")

    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    positive = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, positive)
    sigmas = tensor::vector([1.0, 0.757, 0.522, 0.0])
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = "lcm", rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent), tiling = tiling(tile_size_w = 256, tile_size_h = 256))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-ti2v-5b-img2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — I2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan2.2_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/cat_with_sd_cpp_42.png"
    # @output {"label":"Output video"}
    output_path = "output/wan2-2-ti2v-5b-img2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 480
    # @input {"type":"integer","label":"Height"}
    height = 832
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2_2_ti2v", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2_2_ti2v", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2_2_ti2v", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    video_shape = tensor::shape(video_base)
    mask_blank = tensor::full([video_shape[0], video_shape[1], video_shape[2], 1, 1], 1)
    first_latent = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    base = tensor::replace_slice(video_base, first_latent, axis = 2, start = 0)
    video_mask = tensor::index_fill(mask_blank, axis = 2, indices = [0], value = 0)
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng, base = base, denoise_mask = video_mask, mask_input = true)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-ti2v-5b-txt2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — T2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan2.2_vae.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output video"}
    output_path = "output/wan2-2-ti2v-5b-txt2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部，畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 480
    # @input {"type":"integer","label":"Height"}
    height = 832
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 6.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2_2_ti2v", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2_2_ti2v", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2_2_ti2v", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler, flow_shift = 3.0)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"wan/wan2-2-vace-fun-a14b-ref2video.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/wan.md — R2V

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/Wan2.2-VACE-Fun-A14B-low-noise-Q8_0.gguf"
    # @input {"type":"model","label":"High-noise diffusion model","category":"diffusion_models"}
    high_model_path = "models/diffusion_models/Wan2.2-VACE-Fun-A14B-high-noise-Q8_0.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/umt5-xxl-encoder-Q8_0.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/wan_2.1_vae.safetensors"
    # @input {"type":"model","label":"Low-noise LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"Low-noise LoRA strength","list":true,"default":1}
    lora_strengths = []
    # @input {"type":"model","label":"High-noise LoRAs","category":"loras","list":true,"pair":"high_lora_strengths"}
    high_lora_paths = []
    # @input {"type":"number","label":"High-noise LoRA strength","list":true,"default":1}
    high_lora_strengths = []

    # @input {"type":"image","label":"First frame"}
    first_frame_path = "input/cat_with_sd_cpp_42.png"
    # @output {"label":"Output video"}
    output_path = "output/wan2-2-vace-fun-a14b-ref2video_%05d.avi"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "a lovely cat"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = "色调艳丽，过曝，静态，细节模糊不清，字幕，风格，作品，画作，画面，静止，整体发灰，最差质量，低质量，JPEG压缩残留，丑陋的，残缺的，多余的手指，画得不好的手部，画得不好的脸部， 畸形的，毁容的，形态畸形的肢体，手指融合，静止不动的画面，杂乱的背景，三条腿，背景人很多，倒着走"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 832
    # @input {"type":"integer","label":"Height"}
    height = 480
    # @input {"type":"integer","label":"Frames","min":1}
    frames = 33
    # @input {"type":"integer","label":"FPS","min":1}
    fps = 16

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 18
    # @input {"type":"integer","label":"High-noise steps","min":1}
    high_noise_steps = 8
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 3.5
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn fit_canvas(input, width, height, mode) {
    shape = tensor::shape(input)
    crop_width = math::min(shape[1], math::floor(shape[2] * width / height))
    crop_height = math::min(shape[2], math::floor(shape[1] * height / width))
    start = [math::floor((shape[1] - crop_width) / 2), math::floor((shape[2] - crop_height) / 2)]
    cropped = tensor::crop(input, axes = [1, 2], start = start, size = [crop_width, crop_height])
    return tensor::interpolate(cropped, size = [width, height], axes = [1, 2], mode = mode)
}

fn main() {
    first_frame = image::load(first_frame_path)

    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "wan2", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "wan2", params_backend = "cpu", t5_path = text_path)
    vae = load_vae(vae_path, family = "wan2", params_backend = "cpu")

    rng = make_rng(rng_type, seed = seed)
    video_base = tensor::zeros(latent_shape(vae, width = width, height = height, frames = frames))
    first_frame_pixels = tensor::unsqueeze(image::to_f32(fit_canvas(first_frame, width, height, mode = "nearest"), channels = 3), axis = 2)
    control_blank = tensor::full([width, height, frames, 3, 1], 0.5)
    inactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    reactive = vae_to_dit_latents(vae, vae_encode(vae, control_blank, rng = rng))
    vace_shape = tensor::shape(inactive)
    vace_channels = math::floor(width / vace_shape[0]) * math::floor(height / vace_shape[1])
    vace_mask = tensor::full([vace_shape[0], vace_shape[1], vace_shape[2], vace_channels, 1], 1)
    vace_video = tensor::concat([inactive, reactive], axis = 3)
    vace_reference = vae_to_dit_latents(vae, vae_encode(vae, first_frame_pixels, rng = rng))
    reference_context = tensor::concat([vace_reference, tensor::zeros_like(vace_reference)], axis = 3)
    vace_pixels = tensor::concat([reference_context, vace_video], axis = 2)
    vace_masks = tensor::pad(vace_mask, [0, 0, 0, 0, 1, 0])
    base = tensor::pad(video_base, [0, 0, 0, 0, 1, 0])
    vace_context = tensor::concat([vace_pixels, vace_masks], axis = 3)
    high_unpatched = load_dit(high_model_path, family = "wan2", params_backend = "cpu")
    high_base = apply_loras(high_unpatched, load_loras(high_lora_paths), weights = high_lora_strengths)

    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive, vace_context = vace_context)
    neg = predictor(model, negative, vace_context = vace_context)
    guided = cfg(pos, neg, scale = cfg_scale)
    high_pos = predictor(high_base, positive, vace_context = vace_context)
    high_neg = predictor(high_base, negative, vace_context = vace_context)
    high_guided = cfg(high_pos, high_neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    split = math::min(high_noise_steps, tensor::numel(sigmas) - 1)
    handoff = sample(start, sigmas[:split + 1], predict = high_guided, method = method, rng = rng)
    latent = sample(handoff, sigmas[split:], predict = guided, method = method, rng = rng)
    output_frames = vae_decode(vae, dit_to_vae_latents(vae, latent[:, :, 1:]))
    saved_path = video::save(output_path, {frames = output_frames, fps_num = fps, fps_den = 1}, audio = {})
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"z_image/z-image-base-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/z_image.md — Z-Image-Base

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/z_image_bf16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_4b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/z-image-base-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""
    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A cinematic, melancholic photograph of a solitary hooded figure walking through a sprawling, rain-slicked metropolis at night. The city lights are a chaotic blur of neon orange and cool blue, reflecting on the wet asphalt. The scene evokes a sense of being a single component in a vast machine. Superimposed over the image in a sleek, modern, slightly glitched font is the philosophical quote: 'THE CITY IS A CIRCUIT BOARD, AND I AM A BROKEN TRANSISTOR.' -- moody, atmospheric, profound, dark academic"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 20
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 5.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "z_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "z_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "z_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"z_image/z-image-turbo-controlnet.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    dit_path = "models/diffusion_models/z_image_turbo_bf16.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    encoder_path = "models/text_encoders/qwen_3_4b.safetensors"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"ControlNet","category":"controlnet"}
    controlnet_path = "models/controlnet/z-image-control.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @input {"type":"image","label":"Input image"}
    input_path = "input/pose.png"
    # @output {"label":"Output image","compare":"input_path"}
    output_path = "output/z-image-turbo-controlnet_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A dancer in a bright studio"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 512

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 8
}

fn z_image_control_hint(vae, image, rng) {
    encoded = vae_encode(vae, image, rng = rng, posterior = "mode")
    latent = vae_to_dit_latents(vae, encoded)
    return tensor::pad(latent, [0, 0, 0, 0, 0, 17])
}

fn main() {
    loras = load_loras(lora_paths)
    base_dit = load_dit(dit_path, family = "z_image")
    dit = apply_loras(base_dit, loras, weights = lora_strengths)
    text = load_text_encoder(encoder_path, family = "z_image")
    vae = load_vae(vae_path, family = "z_image")
    control = controlnet::load(controlnet_path, family = "z_image")
    pose = tensor::interpolate(image::load(input_path), size = [width, height], axes = [1, 2])
    rng = make_rng("cuda", seed = seed)
    hint = z_image_control_hint(vae, pose, rng)
    condition = controlnet::apply(encode_prompt(text, prompt, width = width, height = height),
                                 control, hint, strength = 0.8)
    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    noise = tensor::randn_like(base, rng = rng)
    sampling_predictor = predictor(dit, condition)
    sigmas = make_sigmas(sampling_predictor, latent = base, scheduler = "discrete", steps = steps)
    start = add_noise(sampling_predictor, base, noise, sigma = sigmas[0])
    latent = sample(start, sigmas, predict = sampling_predictor, method = "euler", rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"z_image/z-image-turbo-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/z_image.md — Z-Image-Turbo

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/z_image_turbo-Q3_K.gguf"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/Qwen3-4B-Instruct-2507-Q4_K_M.gguf"
    # @input {"type":"model","label":"VAE","category":"vae"}
    vae_path = "models/vae/ae.sft"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/z-image-turbo-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "A cinematic, melancholic photograph of a solitary hooded figure walking through a sprawling, rain-slicked metropolis at night. The city lights are a chaotic blur of neon orange and cool blue, reflecting on the wet asphalt. The scene evokes a sense of being a single component in a vast machine. Superimposed over the image in a sleek, modern, slightly glitched font is the philosophical quote: 'THE CITY IS A CIRCUIT BOARD, AND I AM A BROKEN TRANSISTOR.' -- moody, atmospheric, profound, dark academic"

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 512
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 8
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "z_image", params_backend = "cpu")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "z_image", params_backend = "cpu")
    vae = load_vae(vae_path, family = "z_image", params_backend = "cpu")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    condition = encode_prompt(text, prompt, width = width, height = height)
    predict = predictor(model, condition)
    sigmas = make_sigmas(predict, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(predict, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = predict, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
        {"z_image_l2p/z-image-l2p-txt2img.dgl"sv, R"SD_DGL_TEMPLATE(# version: 0.0.0
# docs/models/z_image_l2p.md — Text-to-image

var {
    # @input {"type":"model","label":"Diffusion model","category":"diffusion_models"}
    model_path = "models/diffusion_models/model-1k-merge.safetensors"
    # @input {"type":"model","label":"Text encoder","category":"text_encoders"}
    text_path = "models/text_encoders/qwen_3_4b.safetensors"
    # @input {"type":"model","label":"LoRAs","category":"loras","list":true,"pair":"lora_strengths"}
    lora_paths = []
    # @input {"type":"number","label":"LoRA strength","list":true,"default":1}
    lora_strengths = []

    # @output {"label":"Output image"}
    output_path = "output/z-image-l2p-txt2img_%05d.png"

    # @input {"type":"textarea","label":"Prompt"}
    prompt = "an origami pig on fire in the middle of a dark room with a pentagram on the floor"
    # @input {"type":"textarea","label":"Negative prompt"}
    negative_prompt = ""

    # @input {"type":"integer","label":"Seed"}
    seed = 42
    # @input {"type":"select","label":"RNG","options":["cuda","cpu"]}
    rng_type = "cuda"
    # @input {"type":"integer","label":"Width"}
    width = 1024
    # @input {"type":"integer","label":"Height"}
    height = 1024

    # @input {"type":"integer","label":"Steps","min":1}
    steps = 30
    # @input {"type":"number","label":"CFG scale"}
    cfg_scale = 2.0
    # @input {"type":"sampler","label":"Method"}
    method = "euler"
    # @input {"type":"scheduler","label":"Scheduler"}
    scheduler = "discrete"
}

fn main() {
    loras = load_loras(lora_paths)
    base_model = load_dit(model_path, family = "z_image_l2p", wtype = "bf16")
    model = apply_loras(base_model, loras, weights = lora_strengths)
    text = load_text_encoder(text_path, family = "z_image_l2p", wtype = "bf16")
    vae = load_vae(model_path, family = "z_image_l2p", wtype = "bf16")

    base = tensor::zeros(latent_shape(vae, width = width, height = height))
    positive = encode_prompt(text, prompt, width = width, height = height)
    negative = encode_prompt(text, negative_prompt, width = width, height = height)
    pos = predictor(model, positive)
    neg = predictor(model, negative)
    guided = cfg(pos, neg, scale = cfg_scale)
    sigmas = make_sigmas(guided, latent = base, steps = steps, scheduler = scheduler)
    rng = make_rng(rng_type, seed = seed)
    start = add_noise(guided, base, tensor::randn_like(base, rng = rng), sigma = sigmas[0])
    latent = sample(start, sigmas, predict = guided, method = method, rng = rng)
    image = vae_decode(vae, dit_to_vae_latents(vae, latent))
    saved_path = image::save(output_path, image)
    return {output_path = saved_path}
}
)SD_DGL_TEMPLATE"sv},
    }};
}();

#endif
