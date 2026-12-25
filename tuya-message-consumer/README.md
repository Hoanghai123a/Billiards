# Tuya Message Queue Consumer

Consumer Java riêng dùng SDK Pulsar chính thức của Tuya. Consumer nhận `devicePropertyMessage`, giải mã AES-GCM v2 và gửi thay đổi `deviceId + switch_1..4` về backend nội bộ. Backend tự ánh xạ thành số bàn theo mỗi công tắc 4 kênh.

Consumer dùng subscription riêng `TUYA_MQ_SUBSCRIPTION` để không cạnh tranh message với Test Channel trên Tuya Developer.
