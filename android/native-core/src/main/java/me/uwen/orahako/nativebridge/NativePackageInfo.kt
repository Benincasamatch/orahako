package me.uwen.orahako.nativebridge

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build

/**
 * Reads package metadata through the API 33 flags overload, falling back to
 * the legacy int overload on releases that predate [PackageManager.PackageInfoFlags].
 */
fun readPackageInfo(context: Context, packageName: String): PackageInfo {
    val manager = context.packageManager
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        manager.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(0))
    } else {
        @Suppress("DEPRECATION")
        manager.getPackageInfo(packageName, 0)
    }
}