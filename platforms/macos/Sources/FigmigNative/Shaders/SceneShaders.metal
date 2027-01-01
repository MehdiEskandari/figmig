#include <metal_stdlib>
using namespace metal;

struct RenderItem {
    ulong id;
    float x;
    float y;
    float width;
    float height;
    uint rgba8;
    float cornerRadius;
    uint flags;
    uint reserved;
};

struct SceneUniforms {
    float2 viewportSize;
    float2 cameraOrigin;
    float cameraScale;
    float backingScale;
    float2 padding;
};

struct RasterVertex {
    float4 position [[position]];
    float2 unitPosition;
    float2 worldSize;
    float cornerRadius;
    uint rgba8;
};

struct GlyphInstance {
    float4 originAndXAxis;
    float4 yAxisAndUVOrigin;
    float4 uvSizeAndPadding;
    uint4 metadata;
};

struct GlyphVertex {
    float4 position [[position]];
    float2 atlasUV;
    uint rgba8 [[flat]];
    uint atlasPage [[flat]];
};

struct GlyphResources {
    texture2d_array<float, access::sample> coverageAtlas [[id(0)]];
    sampler coverageSampler [[id(1)]];
};

struct ImageInstance {
    float4 originAndXAxis;
    float4 yAxisAndUVOrigin;
    float4 uvSizeAndLocalSize;
    uint4 metadata;
};

struct ImageVertex {
    float4 position [[position]];
    float2 unitPosition;
    float2 imageUV;
    float2 localSize;
    float opacity [[flat]];
    float cornerRadius [[flat]];
    uint textureIndex [[flat]];
};

struct ImageResources {
    array<texture2d<float, access::sample>, 1024> textures [[id(0)]];
    sampler imageSampler [[id(1024)]];
};

struct VectorVertex {
    float2 worldPosition;
    uint rgba8;
    uint reserved;
};

struct VectorRasterVertex {
    float4 position [[position]];
    uint rgba8 [[flat]];
};

constant float2 unitQuad[6] = {
    float2(0.0, 0.0),
    float2(1.0, 0.0),
    float2(0.0, 1.0),
    float2(0.0, 1.0),
    float2(1.0, 0.0),
    float2(1.0, 1.0),
};

float4 unpackColor(uint rgba8) {
    return float4(
        float((rgba8 >> 16) & 0xff) / 255.0,
        float((rgba8 >> 8) & 0xff) / 255.0,
        float(rgba8 & 0xff) / 255.0,
        float((rgba8 >> 24) & 0xff) / 255.0
    );
}

vertex RasterVertex sceneVertex(
    uint vertexID [[vertex_id]],
    uint instanceID [[instance_id]],
    const device RenderItem *items [[buffer(0)]],
    constant SceneUniforms &uniforms [[buffer(1)]],
    const device uint *visibleIndices [[buffer(2)]]) {
    RenderItem item = items[visibleIndices[instanceID]];
    float2 unit = unitQuad[vertexID];
    float2 world = float2(item.x, item.y) + unit * float2(item.width, item.height);
    float2 screen = (world - uniforms.cameraOrigin) * uniforms.cameraScale;
    float2 clip = float2(
        screen.x / uniforms.viewportSize.x * 2.0 - 1.0,
        1.0 - screen.y / uniforms.viewportSize.y * 2.0
    );

    RasterVertex output;
    output.position = float4(clip, 0.0, 1.0);
    output.unitPosition = unit;
    output.worldSize = float2(item.width, item.height);
    output.cornerRadius = min(item.cornerRadius, min(item.width, item.height) * 0.5);
    output.rgba8 = item.rgba8;
    return output;
}

float roundedRectangleDistance(float2 unit, float2 size, float radius) {
    float2 point = (unit - 0.5) * size;
    float2 inset = max(size * 0.5 - radius, 0.0);
    float2 delta = abs(point) - inset;
    return length(max(delta, 0.0)) + min(max(delta.x, delta.y), 0.0) - radius;
}

fragment float4 sceneFragment(RasterVertex input [[stage_in]]) {
    float distance = roundedRectangleDistance(
        input.unitPosition,
        input.worldSize,
        input.cornerRadius
    );
    float antialiasWidth = max(fwidth(distance), 0.0001);
    float coverage = 1.0 - smoothstep(-antialiasWidth, antialiasWidth, distance);
    float4 color = unpackColor(input.rgba8);
    return float4(color.rgb * color.a * coverage, color.a * coverage);
}

vertex GlyphVertex glyphVertex(
    uint vertexID [[vertex_id]],
    uint instanceID [[instance_id]],
    const device GlyphInstance *glyphs [[buffer(0)]],
    constant SceneUniforms &uniforms [[buffer(1)]]) {
    GlyphInstance glyph = glyphs[instanceID];
    float2 unit = unitQuad[vertexID];
    float2 world = glyph.originAndXAxis.xy
        + glyph.originAndXAxis.zw * unit.x
        + glyph.yAxisAndUVOrigin.xy * unit.y;
    float2 screen = (world - uniforms.cameraOrigin) * uniforms.cameraScale;

    GlyphVertex output;
    output.position = float4(
        screen.x / uniforms.viewportSize.x * 2.0 - 1.0,
        1.0 - screen.y / uniforms.viewportSize.y * 2.0,
        0.0,
        1.0
    );
    output.atlasUV = float2(
        glyph.yAxisAndUVOrigin.z + unit.x * glyph.uvSizeAndPadding.x,
        glyph.yAxisAndUVOrigin.w + (1.0 - unit.y) * glyph.uvSizeAndPadding.y
    );
    output.rgba8 = glyph.metadata.x;
    output.atlasPage = glyph.metadata.y;
    return output;
}

fragment float4 glyphFragment(
    GlyphVertex input [[stage_in]],
    constant GlyphResources &resources [[buffer(0)]]) {
    float coverage = resources.coverageAtlas.sample(
        resources.coverageSampler,
        input.atlasUV,
        input.atlasPage
    ).r;
    float4 color = unpackColor(input.rgba8);
    float alpha = color.a * coverage;
    return float4(color.rgb * alpha, alpha);
}

vertex ImageVertex imageVertex(
    uint vertexID [[vertex_id]],
    uint instanceID [[instance_id]],
    const device ImageInstance *images [[buffer(0)]],
    constant SceneUniforms &uniforms [[buffer(1)]]) {
    ImageInstance image = images[instanceID];
    float2 unit = unitQuad[vertexID];
    float2 world = image.originAndXAxis.xy
        + image.originAndXAxis.zw * unit.x
        + image.yAxisAndUVOrigin.xy * unit.y;
    float2 screen = (world - uniforms.cameraOrigin) * uniforms.cameraScale;

    ImageVertex output;
    output.position = float4(
        screen.x / uniforms.viewportSize.x * 2.0 - 1.0,
        1.0 - screen.y / uniforms.viewportSize.y * 2.0,
        0.0,
        1.0
    );
    output.unitPosition = unit;
    output.imageUV = image.yAxisAndUVOrigin.zw + unit * image.uvSizeAndLocalSize.xy;
    output.localSize = image.uvSizeAndLocalSize.zw;
    output.opacity = as_type<float>(image.metadata.x);
    output.cornerRadius = as_type<float>(image.metadata.y);
    output.textureIndex = image.metadata.z;
    return output;
}

fragment float4 imageFragment(
    ImageVertex input [[stage_in]],
    constant ImageResources &resources [[buffer(0)]]) {
    float distance = roundedRectangleDistance(
        input.unitPosition,
        input.localSize,
        input.cornerRadius
    );
    float antialiasWidth = max(fwidth(distance), 0.0001);
    float coverage = 1.0 - smoothstep(-antialiasWidth, antialiasWidth, distance);
    float4 sampled = resources.textures[input.textureIndex].sample(
        resources.imageSampler,
        input.imageUV
    );
    float alphaScale = clamp(input.opacity, 0.0, 1.0) * coverage;
    return float4(sampled.rgb * alphaScale, sampled.a * alphaScale);
}

vertex VectorRasterVertex vectorVertex(
    uint vertexID [[vertex_id]],
    const device VectorVertex *vertices [[buffer(0)]],
    constant SceneUniforms &uniforms [[buffer(1)]]) {
    VectorVertex sourceVertex = vertices[vertexID];
    float2 screen = (sourceVertex.worldPosition - uniforms.cameraOrigin) * uniforms.cameraScale;
    VectorRasterVertex output;
    output.position = float4(
        screen.x / uniforms.viewportSize.x * 2.0 - 1.0,
        1.0 - screen.y / uniforms.viewportSize.y * 2.0,
        0.0,
        1.0
    );
    output.rgba8 = sourceVertex.rgba8;
    return output;
}

fragment float4 vectorFragment(VectorRasterVertex input [[stage_in]]) {
    float4 color = unpackColor(input.rgba8);
    return float4(color.rgb * color.a, color.a);
}

fragment float4 selectionFragment(
    RasterVertex input [[stage_in]],
    constant SceneUniforms &uniforms [[buffer(1)]]) {
    float distance = roundedRectangleDistance(
        input.unitPosition,
        input.worldSize,
        input.cornerRadius
    );
    float borderWidth = 1.5 / max(uniforms.cameraScale, 0.000001);
    float antialiasWidth = max(fwidth(distance), 0.0001);
    float coverage = 1.0 - smoothstep(
        borderWidth - antialiasWidth,
        borderWidth + antialiasWidth,
        abs(distance)
    );
    float4 selection = float4(0.05, 0.48, 1.0, 1.0);
    return float4(selection.rgb * coverage, coverage);
}
