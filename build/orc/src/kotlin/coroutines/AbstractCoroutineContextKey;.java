package kotlin.coroutines;
public abstract class AbstractCoroutineContextKey implements kotlin.coroutines.CoroutineContext$Key {
    private final kotlin.jvm.functions.Function1 safeCast;
    private final kotlin.coroutines.CoroutineContext$Key topmostKey;
}
