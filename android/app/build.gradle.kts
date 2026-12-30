plugins {
    alias(libs.plugins.android.application)
}

val build = System.getenv("BUILD_NUMBER")?.toInt() ?: 1
val webDist = rootProject.file("../web/dist")

android {
    namespace = "pl.laz94.astra"
    compileSdk = 35

    defaultConfig {
        applicationId = "pl.laz94.astra"
        minSdk = 26
        targetSdk = 34
        versionCode = build
        versionName = "2.$build"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        create("release") {
            System.getenv("KEYSTORE_FILE")?.let { path ->
                storeFile = file(path)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEYSTORE_ALIAS")
                keyPassword = System.getenv("KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        debug { applicationIdSuffix = ".debug" }
        release {
            isMinifyEnabled = false // код відкритий, а трасування помилок має лишатись читабельним
            if (System.getenv("KEYSTORE_FILE") != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }

    buildFeatures { buildConfig = true }
    androidResources { noCompress += listOf("traineddata", "woff2", "webp") }
    lint { abortOnError = true; warningsAsErrors = false }
}

/** Сторінка їде всередині застосунку, тому він працює без інтернету з першого запуску. */
val copyWeb by tasks.registering(Sync::class) {
    from(webDist) { exclude("sw.js", "manifest.webmanifest") }
    into(layout.buildDirectory.dir("web-assets/web"))
    doFirst { check(webDist.resolve("index.html").exists()) { "Спершу збери сторінку: npm --prefix web run build" } }
}
android.sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("web-assets"))
tasks.named("preBuild") { dependsOn(copyWeb) }

dependencies {
    implementation(project(":core"))
    androidTestImplementation(libs.androidx.test.runner)
    androidTestImplementation(libs.androidx.test.junit)
}
