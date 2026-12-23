package org.wbfmh.dailyexpenses

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

@CapacitorPlugin(
    name = "ReminderNotifier",
    permissions = [
        Permission(
            alias = "notifications",
            strings = [Manifest.permission.POST_NOTIFICATIONS],
        ),
    ],
)
class ReminderNotifierPlugin : Plugin() {

    companion object {
        private const val CHANNEL_ID = "daily_expenses_reminders"
        private const val CHANNEL_NAME = "Daily Reminders"
        private const val DEFAULT_NOTIFICATION_ID = 41001
    }

    override fun load() {
        super.load()
        ensureChannel()
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing != null) return
        val channel = NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Stock out, marketing, low stock, and recipe reminders"
            enableVibration(true)
        }
        manager.createNotificationChannel(channel)
    }

    private fun hasNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    private fun resolveNotificationId(tag: String?): Int {
        if (tag.isNullOrBlank()) return DEFAULT_NOTIFICATION_ID
        val hash = tag.hashCode() and 0x7fffffff
        return if (hash == 0) DEFAULT_NOTIFICATION_ID else 41000 + (hash % 1000)
    }

    @PluginMethod
    fun getPermissionState(call: PluginCall) {
        val state = if (hasNotificationPermission()) {
            "granted"
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            "default"
        } else {
            "denied"
        }
        call.resolve(JSObject().put("state", state))
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || hasNotificationPermission()) {
            val granted = hasNotificationPermission()
            call.resolve(
                JSObject()
                    .put("granted", granted)
                    .put("state", if (granted) "granted" else "denied"),
            )
            return
        }
        requestPermissionForAlias("notifications", call, "notificationsPermissionCallback")
    }

    @PermissionCallback
    private fun notificationsPermissionCallback(call: PluginCall) {
        val granted = hasNotificationPermission()
        call.resolve(
            JSObject()
                .put("granted", granted)
                .put("state", if (granted) "granted" else "denied"),
        )
    }

    @PluginMethod
    fun showNotification(call: PluginCall) {
        val title = call.getString("title")?.trim().orEmpty().ifEmpty { "Daily Expenses" }
        val body = call.getString("body")?.trim().orEmpty()
        val tag = call.getString("tag")?.trim()
        if (body.isEmpty()) {
            call.resolve(JSObject().put("shown", false).put("reason", "empty-body"))
            return
        }
        if (!hasNotificationPermission()) {
            call.resolve(JSObject().put("shown", false).put("reason", "permission-required"))
            return
        }

        ensureChannel()

        val launchIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val pendingIntent = PendingIntent.getActivity(context, 0, launchIntent, pendingFlags)

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pendingIntent)
            .build()

        try {
            NotificationManagerCompat.from(context)
                .notify(resolveNotificationId(tag), notification)
            call.resolve(JSObject().put("shown", true))
        } catch (e: SecurityException) {
            call.resolve(JSObject().put("shown", false).put("reason", "security-exception"))
        }
    }

    @PluginMethod
    fun clearNotification(call: PluginCall) {
        val tag = call.getString("tag")?.trim()
        try {
            NotificationManagerCompat.from(context).cancel(resolveNotificationId(tag))
        } catch (_: Exception) {
            // ignore
        }
        call.resolve(JSObject().put("cleared", true))
    }
}
