package com.dawoer.npullm;
final class BmoeAdapter implements com.dawoer.npullm.BmoeSession$Callbacks {
    private volatile int genNPredict;
    private volatile boolean genThink;
    private final com.dawoer.npullm.LlamaServerManager m;
    private volatile boolean nextTurnFresh;
    private com.dawoer.npullm.BmoeSession session;
}
