export type SkillAssessment = {
  ten_ky_nang?: string;
  diem?: string;
  trinh_do?: string;
  nhan_xet?: string;
};

export type StudentAssessment = {
  ma_thi_sinh?: string;
  ngay_danh_gia?: string;
  ho_ten?: string;
  ngay_sinh?: string;
  diem_tong_quan?: string;
  trinh_do_tong_quan?: string;
  mota_nangluc_tong_quan?: string;
  ky_nang?: SkillAssessment[];
};
