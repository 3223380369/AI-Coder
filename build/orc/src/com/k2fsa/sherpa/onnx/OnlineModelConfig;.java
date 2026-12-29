package com.k2fsa.sherpa.onnx;
public final class OnlineModelConfig {
    private String bpeVocab;
    private boolean debug;
    private String modelType;
    private String modelingUnit;
    private com.k2fsa.sherpa.onnx.OnlineNeMoCtcModelConfig neMoCtc;
    private int numThreads;
    private com.k2fsa.sherpa.onnx.OnlineParaformerModelConfig paraformer;
    private String provider;
    private String tokens;
    private com.k2fsa.sherpa.onnx.OnlineToneCtcModelConfig toneCtc;
    private com.k2fsa.sherpa.onnx.OnlineTransducerModelConfig transducer;
    private com.k2fsa.sherpa.onnx.OnlineZipformer2CtcModelConfig zipformer2Ctc;
}
