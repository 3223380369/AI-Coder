package com.k2fsa.sherpa.onnx;
public final class KeywordSpotterConfig {
    private com.k2fsa.sherpa.onnx.FeatureConfig featConfig;
    private String keywordsFile;
    private float keywordsScore;
    private float keywordsThreshold;
    private int maxActivePaths;
    private com.k2fsa.sherpa.onnx.OnlineModelConfig modelConfig;
    private int numTrailingBlanks;
}
