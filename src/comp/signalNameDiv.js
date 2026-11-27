// Configurable top offset for SVG content
//const baseX = 20; // Base X position for rendering
//const indentPerLevel = 20; // Indentation per nesting level
//const charWidth = 6; // Width of the bracket
import { forwardRef } from "react";
import { useAppConfig } from "../core/config";



const SignalNameDiv = forwardRef(({pos, labelOffset = pos.y, signalNames, hierarchy, height, width}, ref) =>
{
    const namePlateWidth = width;
    const config = useAppConfig().config;
    const namePlateHeight= height;
    const nameOffset = width - 20;//maxLevel * config.indentPerLevel + config.nameStart;
    const textColor = config.darkMode ? "white" : "black" ;
    const bgColor   = config.darkMode ? "transparent" : "white";
    
        return (
            <svg
                x={pos.x}
                y={pos.y}
                ref={ref}
                width={namePlateWidth}
                height={namePlateHeight}
                viewBox={`0 0 ${namePlateWidth} ${namePlateHeight}`}
                display="block"
            >
                <rect
                    key={'backDropNameDiv'}
                    width={namePlateWidth}
                    height={namePlateHeight}
                    fill={bgColor}
                />

                {signalNames.map((labels, i) =>
                    labels.map((label, side) => {
                        if (!label) return null;
                        const baseline = i + 1;
                        const row = labels.length === 2 ? baseline + (side === 0 ? -0.3 : 0.3) : baseline;
                        return (
                            <text
                                key={side + 2 * i}
                                x={nameOffset}
                                y={row * (config.dy + config.offsetY) + labelOffset}
                                fill={textColor}
                                textAnchor="end"
                                fontSize={14}
                                fontFamily="monospace"
                            >
                                {label}
                            </text>
                        );
                    })
                )}
                {hierarchy.map((b, i) => (

                    <RightBracket key={i} bracket={b} color={textColor} posy={labelOffset} />
                ))}
            </svg>
        );
});

export default SignalNameDiv;

function RightBracket({ bracket, color, posy }) {
    const config = useAppConfig().config;
    if(!Object.keys(bracket).includes('text'))return null;
    const groupText = typeof bracket.text === 'string' ? bracket.text : " ";

    const arm = 4.5;
    const x = config.nameStart + (bracket.level * config.indentPerLevel);
    const midY = (config.dy + config.offsetY) * (((bracket.start + bracket.end) / 2) + 1);
    
    const d = `
        M ${x} ${((bracket.start + 1) * (config.dy + config.offsetY)) - 10 + posy}
        h ${-arm}
        V ${((bracket.end + 1) * (config.dy + config.offsetY)) + 10 + posy}
        h ${arm}
    `;

    return (
        <g>
        {/* Bracket */}
        <path
            d={d}
            stroke={color}
            strokeWidth={1.5}
            fill="none"
        />

        {/* Text */}
        <text
            x={0}
            y={0}
            fill={color}
            fontSize={12}
            dominantBaseline="middle"
            textAnchor="middle"
            transform={`translate(${x - (3*arm)}, ${midY + posy}) rotate(-90)`}
            >
            {groupText}
        </text>
        </g>
    );
}



