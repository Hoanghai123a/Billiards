package com.h2billiards;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.tuya.open.sdk.mq.MqConfigs;
import com.tuya.open.sdk.mq.MqConstants;
import com.tuya.open.sdk.mq.MqConsumer;
import com.tuya.open.sdk.mq.MqEnv;
import com.tuya.open.sdk.util.decrypt.AESBaseDecryptor;
import org.apache.pulsar.client.api.Message;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

public final class TuyaMessageConsumer {
  private static final String PULSAR_URL = "pulsar+ssl://mqe-sg.iotbing.com:7285/";
  public static void main(String[] args) throws Exception {
    String id = required("TUYA_CLIENT_ID");
    String secret = required("TUYA_CLIENT_SECRET");
    String backend = env("TUYA_MQ_BACKEND_URL", "http://127.0.0.1:3300") + "/api/internal/tuya/light-event";
    String internalSecret = required("TUYA_MQ_INTERNAL_SECRET");
    MqEnv environment = "PROD".equalsIgnoreCase(env("TUYA_MQ_ENV", "TEST")) ? MqEnv.PROD : MqEnv.TEST;
    System.out.println("Tuya Message Consumer starting: environment=" + environment.getKey() + ", endpoint=" + PULSAR_URL);
    MqConsumer.build().serviceUrl(PULSAR_URL).accessId(id).accessKey(secret).env(environment).messageListener(message -> handle(message, secret, backend, internalSecret)).start();
  }
  private static void handle(Message message, String secret, String backend, String internalSecret) throws Exception {
    try {
      JSONObject envelope = JSON.parseObject(new String(message.getData(), StandardCharsets.UTF_8));
      System.out.println("Tuya message received: id=" + message.getMessageId() + ", encryption=" + message.getProperty(MqConstants.ENCRYPT_MODEL));
      String clear = AESBaseDecryptor.decrypt(envelope.getString("data"), secret.substring(8, 24), message.getProperty(MqConstants.ENCRYPT_MODEL));
      JSONObject root = JSON.parseObject(clear);
      System.out.println("Tuya bizCode: " + root.getString("bizCode"));
    if (!"devicePropertyMessage".equals(root.getString("bizCode"))) return;
      JSONObject data = root.getJSONObject("bizData");
      JSONArray properties = data.getJSONArray("properties");
      for (Object value : properties) {
      JSONObject item = (JSONObject) value;
      if (item.getString("code").matches("switch_[1-4]")) {
        System.out.println("Property received: device=" + data.getString("devId") + ", code=" + item.getString("code") + ", value=" + item.getBooleanValue("value"));
        post(backend, internalSecret, data.getString("devId"), item.getString("code"), item.getBooleanValue("value"), item.getLongValue("time"));
      }
      }
    } catch (Exception error) {
      System.err.println("Tuya message processing failed: " + error.getClass().getSimpleName() + ": " + error.getMessage());
      throw error;
    }
  }
  private static void post(String endpoint, String secret, String deviceId, String code, boolean value, long time) throws Exception {
    JSONObject body = new JSONObject(); body.put("deviceId", deviceId); body.put("code", code); body.put("value", value); body.put("reportedAt", time);
    HttpURLConnection connection = (HttpURLConnection) new URL(endpoint).openConnection(); connection.setRequestMethod("POST"); connection.setDoOutput(true); connection.setRequestProperty("Content-Type", "application/json"); connection.setRequestProperty("X-Tuya-MQ-Secret", secret);
    try (OutputStream output = connection.getOutputStream()) { output.write(body.toJSONString().getBytes(StandardCharsets.UTF_8)); }
    int status = connection.getResponseCode();
    System.out.println("Backend light event response: HTTP " + status);
    if (status / 100 != 2) throw new IllegalStateException("Backend rejected light event: " + status);
  }
  private static String required(String name) { String value = System.getenv(name); if (value == null || value.trim().isEmpty()) throw new IllegalStateException("Missing " + name); return value; }
  private static String env(String name, String fallback) { String value = System.getenv(name); return value == null || value.trim().isEmpty() ? fallback : value; }
}
