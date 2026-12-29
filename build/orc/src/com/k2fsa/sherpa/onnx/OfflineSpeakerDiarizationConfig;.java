package com.k2fsa.sherpa.onnx;
public final class OfflineSpeakerDiarizationConfig {
    private com.k2fsa.sherpa.onnx.FastClusteringConfig clustering;
    private com.k2fsa.sherpa.onnx.SpeakerEmbeddingExtractorConfig embedding;
    private float minDurationOff;
    private float minDurationOn;
    private com.k2fsa.sherpa.onnx.OfflineSpeakerSegmentationModelConfig segmentation;
}
