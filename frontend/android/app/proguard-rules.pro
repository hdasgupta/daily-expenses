# Capacitor core and plugin annotations
-keep class com.getcapacitor.** { *; }
-keep interface com.getcapacitor.** { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public *;
}
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers @com.getcapacitor.annotation.CapacitorPlugin class * {
    @com.getcapacitor.PluginMethod public *;
}

# Keep MainActivity and WebView JavaScript interfaces (allow R8 to shrink everything else)
-keep class org.wbfmh.dailyexpenses.MainActivity { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# AndroidX Credential Manager (only keep Play Services provider classes if present)
-keep class androidx.credentials.playservices.** { *; }
-dontwarn androidx.credentials.**

# Preserve source file and line numbers for readable crash stack traces
-keepattributes SourceFile,LineNumberTable
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

# Jetpack Room (non-lite flavors)
-keep class * extends androidx.room.RoomDatabase
-keep @androidx.room.Entity class * { *; }
-dontwarn androidx.room.paging.**
