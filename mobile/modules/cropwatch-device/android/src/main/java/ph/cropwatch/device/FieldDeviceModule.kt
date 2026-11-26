package ph.cropwatch.device

import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.SoundPool
import android.os.Build
import android.os.PowerManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import android.speech.RecognitionListener
import android.speech.SpeechRecognizer
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class FieldDeviceModule : Module() {
  private var pool: SoundPool? = null
  private var click = 0
  private var loaded = false
  private var panPosition = 0f
  private fun playClick() {
    val p = panPosition.coerceIn(-1f, 1f) * .6f
    pool?.play(click, .32f * (1f - maxOf(0f, p)), .32f * (1f + minOf(0f, p)), 1, 0, 1f)
  }
  private var pending: Promise? = null

  override fun definition() = ModuleDefinition {
    Name("CropWatchFieldDevice")
    Function("powerSaver") {
      val power = appContext.reactContext?.getSystemService(Context.POWER_SERVICE) as? PowerManager
      power?.isPowerSaveMode ?: true
    }
    Function("tapSound") { pan: Double ->
      val context = appContext.reactContext
      val audio = context?.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
      if (context != null && audio?.ringerMode == AudioManager.RINGER_MODE_NORMAL) {
        panPosition = pan.toFloat()
        if (pool == null) {
          val effects = SoundPool.Builder().setMaxStreams(1).setAudioAttributes(AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).build()
          pool = effects
          effects.setOnLoadCompleteListener { _, _, status -> loaded = status == 0; if (loaded) playClick() }
          click = effects.load(context, R.raw.cropwatch_tap, 1)
        } else if (loaded) playClick()
      }
    }
    Function("speechAvailable") {
      appContext.reactContext?.let { SpeechRecognizer.isRecognitionAvailable(it) } ?: false
    }
    AsyncFunction("dictate") { locale: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null || pending != null || locale !in setOf("en-PH", "fil-PH", "ceb-PH")) {
        promise.reject("E_SPEECH", "Start one supported dictation at a time.", null)
      } else {
        pending = promise
        try {
          val listener = SpeechRecognizer.createSpeechRecognizer(context)
          recognizer = listener
          listener.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(value: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(results: Bundle?) {}
            override fun onEvent(type: Int, params: Bundle?) {}
            override fun onResults(results: Bundle?) {
              if (recognizer === listener) finish(results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull())
            }
            override fun onError(code: Int) {
              if (recognizer === listener) {
                finish(null, code != SpeechRecognizer.ERROR_NO_MATCH && code != SpeechRecognizer.ERROR_SPEECH_TIMEOUT)
              }
            }
          })
          listener.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            if (Build.VERSION.SDK_INT >= 34) {
              val languages = arrayListOf("en-PH", "fil-PH", "ceb-PH")
              putExtra(RecognizerIntent.EXTRA_ENABLE_LANGUAGE_SWITCH, RecognizerIntent.LANGUAGE_SWITCH_BALANCED)
              putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES, languages)
              putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES, languages)
            }
          })
          main.postDelayed(timeout, 60000)
        } catch (error: Exception) {
          finish(null, true)
        }
      }
    }.runOnQueue(Queues.MAIN)
    Function("stopDictation") { main.post { recognizer?.stopListening() }; Unit }
    Function("cancelDictation") { main.post { finish(null) }; Unit }
    OnActivityEntersBackground { main.post { finish(null) } }
    OnDestroy { main.post { finish(null) }; loaded = false; pool?.release(); pool = null }
  }

  private val main = Handler(Looper.getMainLooper())
  private var recognizer: SpeechRecognizer? = null
  private val timeout = Runnable { finish(null) }

  private fun finish(text: String?, failed: Boolean = false) {
    main.removeCallbacks(timeout)
    val result = pending
    pending = null
    val listener = recognizer
    recognizer = null
    listener?.destroy()
    if (failed) result?.reject("E_SPEECH", "Speech recognition is unavailable.", null)
    else result?.resolve(text)
  }
}
