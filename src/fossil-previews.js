const FOSSIL_MUSEUM_IMAGES = {
  甲龙: "2/25/NH_Ankylosaurus_Museum.jpg",
  帝龟: "a/a5/NH_Archelon_Museum.jpg",
  腕龙: "1/14/NH_Brachiosaurus_Museum.jpg",
  恐爪龙: "3/3b/NH_Deinonychus_Museum.jpg",
  异齿龙: "d/d7/NH_Dimetrodon_Museum.jpg",
  梁龙: "a/af/NH_Diplodocus_Museum.jpg",
  禽龙: "7/78/NH_Iguanodon_Museum.jpg",
  大角鹿: "3/34/NH_Megaloceros_Museum.jpg",
  无齿翼龙: "8/8a/NH_Pteranodon_Museum.jpg",
  风神翼龙: "c/c7/NH_Quetzalcoatlus_Museum.jpg",
  长毛象: "3/3b/NH_Mammoth_Museum.jpg",
  巨角犀: "d/dd/NH_Megacerops_Museum.jpg",
  大眼鱼龙: "b/b9/NH_Ophthalmosaurus_Museum.jpg",
  副栉龙: "d/d9/NH_Parasaurolophus_Museum.jpg",
  双叶铃木龙: "a/a5/NH_Plesiosaurus_Museum.jpg",
  剑齿虎: "3/33/NH_Sabertooth_Tiger_Museum.jpg",
  棘龙: "1/18/NH_Spinosaurus_Museum.jpg",
  暴龙: "3/39/NH_T._Rex_Museum.jpg",
  三角龙: "5/5a/NH_Triceratops_Museum.jpg",
};

const FOSSIL_GAMEWITH_IMAGES = {
  厚头龙: { file: "5f81bb0e6d3240299588902122348921.jpg", article: 193865 },
  剑龙: { file: "bd392730c141a7419cc811afebd5dd46.jpg", article: 193856 },
};

function fossilPreviewImage(group) {
  if (Object.hasOwn(FOSSIL_MUSEUM_IMAGES, group)) {
    const path = FOSSIL_MUSEUM_IMAGES[group];
    return {
      image: `https://dodo.ac/np/images/${path}`,
      source: `https://nookipedia.com/wiki/File:${path.split("/").at(-1)}`,
      credit: "Nookipedia",
    };
  }
  if (Object.hasOwn(FOSSIL_GAMEWITH_IMAGES, group)) {
    const { file, article } = FOSSIL_GAMEWITH_IMAGES[group];
    return {
      image: `https://img.gamewith.jp/img/${file}`,
      source: `https://gamewith.jp/atsumori/article/show/${article}`,
      credit: "GameWith",
    };
  }
  return null;
}
