package com.k2fsa.sherpa.onnx;
public final class OfflineModelConfig {
    private String bpeVocab;
    private com.k2fsa.sherpa.onnx.OfflineCanaryModelConfig canary;
    private boolean debug;
    private com.k2fsa.sherpa.onnx.OfflineDolphinModelConfig dolphin;
    private com.k2fsa.sherpa.onnx.OfflineFireRedAsrModelConfig fireRedAsr;
    private String modelType;
    private String modelingUnit;
    private com.k2fsa.sherpa.onnx.OfflineMoonshineModelConfig moonshine;
    private com.k2fsa.sherpa.onnx.OfflineNemoEncDecCtcModelConfig nemo;
    private int numThreads;
    private com.k2fsa.sherpa.onnx.OfflineParaformerModelConfig paraformer;
    private String provider;
    private com.k2fsa.sherpa.onnx.OfflineSenseVoiceModelConfig senseVoice;
    private String teleSpeech;
    private String tokens;
    private com.k2fsa.sherpa.onnx.OfflineTransducerModelConfig transducer;
    private com.k2fsa.sherpa.onnx.OfflineWenetCtcModelConfig wenetCtc;
    private com.k2fsa.sherpa.onnx.OfflineWhisperModelConfig whisper;
    private com.k2fsa.sherpa.onnx.OfflineZipformerCtcModelConfig zipformerCtc;
}
