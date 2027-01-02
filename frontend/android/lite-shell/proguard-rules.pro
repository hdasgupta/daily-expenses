-keep class org.wbfmh.dailyexpenses.lite.MainActivity { *; }
-assumenosideeffects class android.util.Log {
    public static *** d(...);
    public static *** v(...);
    public static *** i(...);
}
