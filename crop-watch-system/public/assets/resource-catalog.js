export const resources = [
  {
    slug: 'rice-field-scouting', title: 'Scout a rice field for damage', crop: 'Rice', topic: 'Pests', icon: 'leaf',
    description: 'Compare healthy and affected plants, check where damage starts, and record signs that can help a reviewer.',
    keywords: 'stem borer brown planthopper hopperburn deadheart whitehead insect feeding palay',
    image: ['mindanao-field-small.webp', 'Rice harvesting in Dipolog City'],
    sections: [
      ['Look at the pattern', 'Walk a safe route through the plot and compare several affected plants with plants that look healthy. Note whether the damage is concentrated at an edge, in patches, or across the field. Record the crop stage and which plant parts are affected.'],
      ['Record the signs you can see', 'PhilRice describes symptoms such as a dried central shoot during vegetative growth and a white panicle during grain development in its material on stem borers. Similar-looking damage can have different causes. A wide photo and a close view of the affected part give an agricultural technician more context.'],
    ],
    sources: [['PhilRice · PalayCheck pest management', 'https://www.pinoyrice.com/palaycheck/pest-management/'],
      ['PhilRice · Field guide to rice field organisms', 'https://www.philrice.gov.ph/wp-content/uploads/2023/02/Field-Guide_-Harmful-and-useful-organisms-in-Philippine-rice-fields-Insects-and-Non-insects.pdf']],
  },
  {
    slug: 'rice-leaf-symptoms', title: 'Document rice leaf symptoms', crop: 'Rice', topic: 'Diseases', icon: 'leaf',
    description: 'Capture useful details about spots, streaks, and affected areas when rice leaves change.',
    keywords: 'rice blast bacterial leaf blight brown spot lesion discoloration palay',
    sections: [
      ['Describe the mark', 'Note its shape, color, and position on the leaf. Take one photo that shows the entire leaf and one close-up with a sense of scale. Also record whether the plants are at the seedling, vegetative, or reproductive stage.'],
      ['Include field context', 'The IRRI field guide distinguishes several rice diseases by how lesions look and where they appear. Take pictures of more than one affected plant when possible and record how widespread the change is. Share these observations with the assigned technician for review.'],
    ],
    sources: [['International Rice Research Institute · Diagnostic guide to rice diseases', 'https://www.knowledgebank.irri.org/images/docs/diagnostic-of-common-diseases-of-rice.pdf']],
  },
  {
    slug: 'corn-fall-armyworm', title: 'Look for feeding damage in corn', crop: 'Corn', topic: 'Pests', icon: 'search',
    description: 'Learn what to record when you see ragged leaves, debris, or feeding damage around the whorl.',
    keywords: 'maize mais fall armyworm FAW whorl caterpillar holes frass uod corn',
    sections: [
      ['Check the youngest leaves', 'The Department of Agriculture describes feeding damage around the whorl, where the youngest leaves emerge. As damaged leaves unfold they can show ragged holes. Look for sawdust-like material as well as the holes themselves.'],
      ['Record how much of the field is affected', 'Note the plant growth stage, when the damage appeared, and how many plants you checked. Photograph a few affected plants and the field pattern. If you can safely see a larva, include a clear photo and let the reviewer identify it.'],
    ],
    sources: [['DA Caraga · Fall armyworm guide in Cebuano', 'https://caraga.da.gov.ph/wp-content/uploads/Publication/CornProgram/cy2022/Pagmatikod-ug-Pagdumala-sa-Fall-Armyworm.pdf'],
      ['DA Bicol · Fall armyworm surveillance protocol', 'https://bicol.da.gov.ph/wp-content/uploads/2021/04/FAW-SURVEILANCE-AND-MANAGEMENT-PROTOCOL_10272020.pdf']],
  },
  {
    slug: 'banana-plant-symptoms', title: 'Report visible changes in banana plants', crop: 'Banana', topic: 'Diseases', icon: 'leaf',
    description: 'Use the location of streaks, wilting, or changes in new growth to describe what you observed.',
    keywords: 'saging wilt fusarium Panama bunchy top leaf streak pseudostem yellow leaves',
    image: ['tagum-banana-card.webp', 'Banana plants in a plantation in Tagum'],
    sections: [
      ['Separate the observations', 'The DA banana guide describes different signs across its disease entries. For example, some entries mention leaf streaks or wilting, while others describe splitting of the pseudostem or narrow, upright leaves. Record which signs you actually see and which plants show them.'],
      ['Make comparison possible', 'Capture the whole plant and the affected part. Note the variety if you know it and whether the signs appear on older leaves, new leaves, or stems. Keep potentially affected planting material in place while you seek guidance from the agriculture office.'],
    ],
    sources: [['Department of Agriculture · Banana production guide', 'https://car.da.gov.ph/wp-content/uploads/2023/06/BANANA-FINAL.pdf']],
  },
  {
    slug: 'coconut-palm-observations', title: 'Check the newest leaves on a coconut palm', crop: 'Coconut', topic: 'Prevention', icon: 'leaf',
    description: 'Use routine observations to identify changes worth sharing with your agriculture office.',
    keywords: 'lubi coconut leaf beetle brontispa palms bud yellowing wilt curled',
    image: ['surigao-coconut-fields-card.webp', 'Cultivated fields and coconut groves in Surigao del Norte'],
    sections: [
      ['Compare new and older growth', 'The coconut good agricultural practices standard describes yellowing leaves, wilted buds, and curled leaflets in its section on coconut leaf beetle. Check where signs appear and whether nearby palms show a similar pattern.'],
      ['Report from a safe vantage point', 'Take a clear photo of the crown from ground level if it is safe. Record the date, how many palms appear affected, and whether the signs are on young or mature growth. Ask local agricultural staff to assess the observations.'],
    ],
    sources: [['BAFS and Philippine Coconut Authority · Good agricultural practices for coconut', 'https://www.pca.gov.ph/images/cocotech/PNS_BAFS_238_2018_Code_of_Good_Agricultural_Practices_for_Coconut.pdf']],
  },
  {
    slug: 'cacao-pod-changes', title: 'Record spots and rot on cacao pods', crop: 'Cacao', topic: 'Diseases', icon: 'search',
    description: 'Document the pod, tree, and field pattern so agricultural staff can review the symptoms.',
    keywords: 'cocoa kakaw black pod rot phytophthora stem canker pod borer lesion',
    sections: [
      ['Photograph pods on the tree', 'The ATI Davao guide covers black pod rot, stem canker, and pod borer separately. Photograph the discoloration or damage, note the pod stage, and include a picture of the rest of the tree. Record any visible trunk lesions as a separate observation.'],
      ['Describe the affected area', 'State whether you observed one affected pod, several pods on a tree, or a change across nearby trees. The guide is available in Cebuano if you want to read the descriptions before completing a field report.'],
    ],
    sources: [['ATI Davao · Cacao production guide in Cebuano', 'https://ati2.da.gov.ph/ati-11/content/sites/default/files/2025-04/Cacao%20Productio%20Guide%20bisaya-1%20copy.pdf']],
  },
  {
    slug: 'vegetable-crop-symptoms', title: 'Describe symptoms on vegetable crops', crop: 'Vegetables', topic: 'Crop Health', icon: 'search',
    description: 'Keep track of the crop, affected parts, and visible changes in a mixed vegetable plot.',
    keywords: 'tomato eggplant okra talong sitaw pechay vegetables wilt fruit borer whiteflies leaf curl',
    sections: [
      ['Name the plant and the affected part', 'In a mixed plot, report which crop is affected. Check whether the change is on leaves, stems, fruit, or roots. The DA vegetable industry roadmap lists different pest and disease concerns for crops such as tomato, eggplant, and okra.'],
      ['Show the overall pattern', 'Record whether plants wilt, leaves curl, or fruit shows holes. Give the approximate number of affected plants and a photo showing the distribution. Mention visible insects only when you observed them directly.'],
    ],
    sources: [['DA High Value Crops Development Program · Philippine Vegetable Industry Roadmap, table 37', 'https://hvcdp.da.gov.ph/wp-content/uploads/2023/07/Philippine-Vegetable-Industry-Roadmap.pdf']],
  },
  {
    slug: 'sweetpotato-feeding-signs', title: 'Look for feeding signs in sweetpotato', crop: 'Root crops', topic: 'Pests', icon: 'search',
    description: 'Recognize what to photograph when sweetpotato vines or roots have punctures or tunnels.',
    keywords: 'sweet potato sweetpotato camote kamote weevil puncture tunnel vine cassava gabi root crop',
    sections: [
      ['Describe the damage on the plant', 'The DA sweetpotato guide describes small punctures and tunnels in vines, stems, or roots in its discussion of sweetpotato weevil. Write down which part shows the damage and whether it was visible before or after harvest.'],
      ['Photograph the evidence', 'If you already have an affected root, take a close photo of the surface and any visible tunneling. Include the date and field location. PhilRootcrops lists additional crop-specific guides for farmers and extension workers.'],
    ],
    sources: [['DA Cagayan Valley · Sweetpotato production guide', 'https://cagayanvalley.da.gov.ph/wp-content/uploads/2018/02/sweet_potato.pdf'],
      ['Visayas State University · PhilRootcrops pest management publications', 'https://philrootcrops.vsu.edu.ph/resources/publication/37-philrootcrops-pest-management']],
  },
  {
    slug: 'prepare-a-field-report', title: 'Prepare a clear field report', crop: 'All crops', topic: 'Reporting Guidance', icon: 'reports',
    description: 'Know what to collect before you submit a suspected incident and how to follow it afterward.',
    keywords: 'photo upload incident report location barangay reference number MAO submit unknown symptoms',
    sections: [
      ['Collect the basics', 'Write down the crop, observation date, barangay, and what changed. If you are unsure of the cause, use Unknown / Not Sure. Add a photo of the affected area and a close-up where it helps explain the observation.'],
      ['Keep the reference', 'Once CropWatch confirms submission, save the reference number. Open My Reports to see changes to the case or respond when the agriculture office requests clarification.'],
    ],
    sources: [['CropWatch · Reporting workflow and checklist', '/#reporting-guide']],
  },
  {
    slug: 'caraga-crop-context', title: 'Farming and crop support in Caraga', crop: 'All crops', topic: 'General Farming', icon: 'map',
    description: 'See how the region’s agricultural programs cover staple crops, root crops, fruit, and vegetables.',
    keywords: 'region XIII Caraga banana cassava cacao rice corn vegetables extension regional RCPC',
    image: ['surigao-coconut-fields-card.webp', 'Agricultural landscape in Surigao del Norte'],
    sections: [
      ['A region with many crops', 'DA Caraga’s regional materials cover commodities such as rice, corn, cassava, cacao, banana, and vegetables. Use the crop directory to find guidance for the crop you observed and the coverage page to find the correct local reporting area.'],
      ['Find the appropriate local service', 'DA Caraga describes crop protection services including plant disease diagnosis and pest forecasting in its Citizen’s Charter. Check the agency’s published materials for current service details and speak with your agriculture office about local procedures.'],
    ],
    sources: [['DA Caraga · Regional agriculture programs', 'https://caraga.da.gov.ph/wp-content/uploads/photo-gallery/CARAGA-Harmonized_One-DA-Approach_18-Key-Strategies_Optimized.pdf'],
      ['DA Caraga · Citizen’s Charter', 'https://caraga.da.gov.ph/wp-content/uploads/CCharter/CY2022/DA-Caraga-Citizens-Charter-2022_V3.pdf']],
  },
];

export const resourceCrops = [...new Set(resources.map(({ crop }) => crop))].filter((crop) => crop !== 'All crops');
export const resourceTopics = [...new Set(resources.map(({ topic }) => topic))].sort();
