import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { CameraView } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';

type Props = {
  visible: boolean;
  onClose: () => void;
  onCapture: (uri: string) => void;
  onError: () => void;
};

/** Chụp ảnh bill trong app để Android không phải mở Activity camera bên ngoài. */
export function ReceiptCameraModal({ visible, onClose, onCapture, onError }: Props) {
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [capturing, setCapturing] = useState(false);

  useEffect(() => {
    if (!visible) {
      setReady(false);
      setCapturing(false);
    }
  }, [visible]);

  if (!visible) return null;

  const takePicture = async () => {
    if (!ready || capturing || !camera.current) return;
    setCapturing(true);
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.9, exif: false, base64: false });
      if (!photo?.uri) throw new Error('Camera did not return a photo.');
      onCapture(photo.uri);
    } catch {
      setCapturing(false);
      onError();
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.screen}>
        <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" mode="picture"
          onCameraReady={() => setReady(true)} onMountError={onError} />
        <SafeAreaView style={styles.overlay}>
          <View style={styles.topBar}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close receipt camera" hitSlop={10}
              onPress={onClose} style={styles.iconButton}>
              <Ionicons name="close" size={25} color="#FFFFFF" />
            </Pressable>
            <Text style={styles.title}>Take receipt photo</Text>
            <View style={styles.iconSpacer} />
          </View>
          <View style={styles.controls}>
            <Text style={styles.hint}>Place the bill inside the frame and keep the amount readable.</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Take receipt photo"
              accessibilityState={{ disabled: !ready || capturing }} disabled={!ready || capturing}
              onPress={() => { void takePicture(); }}
              style={({ pressed }) => [styles.shutterOuter, pressed && styles.pressed, (!ready || capturing) && styles.disabled]}>
              {capturing ? <ActivityIndicator color="#FFFFFF" /> : <View style={styles.shutterInner} />}
            </Pressable>
            {!ready && !capturing ? <Text style={styles.loading}>Starting camera…</Text> : null}
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000' },
  overlay: { ...StyleSheet.absoluteFill, justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 18 },
  topBar: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: 'rgba(0, 0, 0, 0.48)' },
  iconSpacer: { width: 44 },
  title: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  controls: { alignItems: 'center', gap: 14, paddingBottom: 14 },
  hint: { maxWidth: 300, color: '#FFFFFF', fontSize: 14, lineHeight: 20, fontWeight: '600', textAlign: 'center', backgroundColor: 'rgba(0, 0, 0, 0.52)', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14 },
  shutterOuter: { width: 76, height: 76, alignItems: 'center', justifyContent: 'center', borderRadius: 38, borderWidth: 4, borderColor: '#FFFFFF', backgroundColor: 'rgba(255, 255, 255, 0.18)' },
  shutterInner: { width: 56, height: 56, borderRadius: 28, backgroundColor: '#FFFFFF' },
  loading: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.55 },
});
