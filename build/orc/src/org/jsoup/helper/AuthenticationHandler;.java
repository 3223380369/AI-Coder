package org.jsoup.helper;
 class AuthenticationHandler extends java.net.Authenticator {
    static final int MaxAttempts = 5;
    static org.jsoup.helper.AuthenticationHandler$AuthShim handler;
    int attemptCount;
    org.jsoup.helper.RequestAuthenticator auth;
}
