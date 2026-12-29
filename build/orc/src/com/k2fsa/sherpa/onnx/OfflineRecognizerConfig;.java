package com.k2fsa.sherpa.onnx;
public final class OfflineRecognizerConfig {
    private float blankPenalty;
    private String decodingMethod;
    private com.k2fsa.sherpa.onnx.FeatureConfig featConfig;
    private String hotwordsFile;
    private float hotwordsScore;
    private com.k2fsa.sherpa.onnx.HomophoneReplacerConfig hr;
    private int maxActivePaths;
    private com.k2fsa.sherpa.onnx.OfflineModelConfig modelConfig;
    private String ruleFars;
    private String ruleFsts;
}
