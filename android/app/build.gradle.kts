plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.sodana.app"
    compileSdk = 33

    defaultConfig {
        applicationId = "com.sodana.app"
        minSdk = 23
        targetSdk = 23
        versionCode = 4
        versionName = "1.1.2"
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }

    kotlinOptions {
        jvmTarget = "1.8"
    }
}
