plugins {
    id("com.android.application") version "3.5.4" apply false
    id("kotlin-android") version "1.3.72" apply false
}

allprojects {
    repositories {
        google()
        mavenCentral()
    }
}
