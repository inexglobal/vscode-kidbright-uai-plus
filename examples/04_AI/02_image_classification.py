# จำแนกภาพ 1000 ประเภท (ImageNet) ด้วยโมเดล MobileNetV2 ที่มากับบอร์ด อ้างอิง MaixPy examples/vision/ai_vision
from maix import camera, display, image, nn, app

classifier = nn.Classifier(model="/root/models/mobilenetv2.mud", dual_buff=True)
cam = camera.Camera(classifier.input_width(), classifier.input_height(), classifier.input_format())
disp = display.Display()

while not app.need_exit():
    img = cam.read()
    max_idx, max_prob = classifier.classify(img)[0]
    img.draw_string(10, 10, f"{max_prob:5.2f}: {classifier.labels[max_idx]}", image.COLOR_RED)
    img = img.resize(disp.width(), disp.height(), image.Fit.FIT_CONTAIN)  # ขยายให้เต็มจอ
    disp.show(img)
