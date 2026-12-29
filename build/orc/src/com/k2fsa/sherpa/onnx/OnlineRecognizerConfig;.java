package com.k2fsa.sherpa.onnx;
public final class OnlineRecognizerConfig {
    private float blankPenalty;
    private com.k2fsa.sherpa.onnx.OnlineCtcFstDecoderConfig ctcFstDecoderConfig;
    private String decodingMethod;
    private boolean enableEndpoint;
    private com.k2fsa.sherpa.onnx.EndpointConfig endpointConfig;
    private com.k2fsa.sherpa.onnx.FeatureConfig featConfig;
    private String hotwordsFile;
    private float hotwordsScore;
    private com.k2fsa.sherpa.onnx.HomophoneReplacerConfig hr;
    private com.k2fsa.sherpa.onnx.OnlineLMConfig lmConfig;
    private int maxActivePaths;
    private com.k2fsa.sherpa.onnx.OnlineModelConfig modelConfig;
    private String ruleFars;
    private String ruleFsts;
}
