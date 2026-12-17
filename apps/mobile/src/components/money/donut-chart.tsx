import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

export type DonutSlice = {
    key: string;
    value: number;
    color: string;
};

type Props = {
    slices: DonutSlice[];
    size?: number;
    thickness?: number;
    /** Що показати в дірці кільця: зазвичай загальну суму. */
    children?: ReactNode;
};

// Проміжок між частинами кільця, у пікселях уздовж кола: щоб сусідні частини не зливалися.
const GAP = 2;

/** Кільцева діаграма: частки за порядком, починаючи згори за годинниковою стрілкою. */
export function DonutChart({ slices, size = 168, thickness = 22, children }: Props) {
    const radius = (size - thickness) / 2;
    const center = size / 2;
    const circumference = 2 * Math.PI * radius;
    const total = slices.reduce((sum, slice) => sum + slice.value, 0);
    // Одна частка — суцільне кільце без проміжку.
    const gap = slices.length > 1 ? GAP : 0;

    let start = 0;
    const arcs = slices.map((slice) => {
        const length = total > 0 ? (slice.value / total) * circumference : 0;
        const arc = { ...slice, start, length: Math.max(length - gap, 0.5) };
        start += length;
        return arc;
    });

    return (
        <View style={{ width: size, height: size }}>
            <Svg width={size} height={size}>
                {arcs.map((arc) => (
                    <Circle
                        key={arc.key}
                        cx={center}
                        cy={center}
                        r={radius}
                        fill="none"
                        stroke={arc.color}
                        strokeWidth={thickness}
                        strokeDasharray={`${arc.length} ${circumference}`}
                        strokeDashoffset={-arc.start}
                        transform={`rotate(-90 ${center} ${center})`}
                    />
                ))}
            </Svg>
            <View style={[StyleSheet.absoluteFill, styles.center]}>{children}</View>
        </View>
    );
}

const styles = StyleSheet.create({
    center: {
        alignItems: 'center',
        justifyContent: 'center',
    },
});